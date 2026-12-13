import type { WebhookStore } from "./webhook";
import { z } from "zod";
import type { Env } from "./env";
import { GraphClient, MetaGraphError, type TokenClass } from "./graph";

export type Role = "admin" | "editor" | "viewer";
export const ROLES = ["viewer", "editor", "admin"] as const satisfies readonly Role[];

export interface Actor {
  id: string;
  role: Role;
  auth: "cloudflare_access" | "bearer" | "service";
  // 有設就只能用這些 tool（給 agent 的 key 用來收窄範圍）；只會再縮小，不會讓角色多出權限。
  tools?: ReadonlySet<string>;
}

// sleep 可注入：測試不能真的等轉檔的秒數。
export type Ctx = { env: Env; graph: GraphClient; now: () => Date; actor: Actor; sleep?: (ms: number) => Promise<void>; webhooks?: WebhookStore };

export type ActionKind = "read" | "write" | "admin";

export type ActionDef<I extends z.ZodObject, O extends z.ZodObject> = {
  name: string;
  title: string;
  description: string;
  kind: ActionKind;
  // 只能調高門檻：私訊內容雖然是讀取，也要 editor 以上（#14）。
  minRole?: Role;
  // 用哪一類 Meta token；不寫就依 kind：write＝content，其他＝read。
  token?: TokenClass;
  input: I;
  output: O;
  run: (input: z.infer<I>, ctx: Ctx) => Promise<z.input<O>>;
};

export function defineAction<I extends z.ZodObject, O extends z.ZodObject>(def: ActionDef<I, O>): ActionDef<I, O> {
  return def;
}

// biome-ignore lint: registry 內每個 action 的型別都不同
export type AnyAction = ActionDef<any, any>;

export function minRoleFor(kind: ActionKind): Role {
  return kind === "read" ? "viewer" : kind === "write" ? "editor" : "admin";
}

export function tokenClassOf(action: Pick<AnyAction, "kind" | "token">): TokenClass {
  return action.token ?? (action.kind === "write" ? "content" : "read");
}

export function minRoleOf(action: Pick<AnyAction, "kind" | "minRole">): Role {
  const base = minRoleFor(action.kind);
  const extra = action.minRole;
  return extra && ROLES.indexOf(extra) > ROLES.indexOf(base) ? extra : base;
}

export function canUse(role: Role, action: Pick<AnyAction, "kind" | "minRole">): boolean {
  return ROLES.indexOf(role) >= ROLES.indexOf(minRoleOf(action));
}

export function allowed(actor: Actor, action: Pick<AnyAction, "kind" | "name" | "minRole">): boolean {
  return canUse(actor.role, action) && (!actor.tools || actor.tools.has(action.name));
}

export type ActionResult =
  | { ok: true; data: Record<string, unknown> }
  | {
      ok: false;
      code: "not_found" | "forbidden" | "writes_disabled" | "invalid_input" | "graph_error" | "output_invalid" | "error";
      error: string;
      issues?: Array<{ path: string; message: string }>;
      graph?: { status: number } & MetaGraphError["meta"];
    };

function issuesOf(error: z.ZodError) {
  return error.issues.map((i) => ({ path: i.path.map(String).join("."), message: i.message }));
}

// 所有入口（MCP、日後的 dashboard API）都走這裡：權限、寫入開關、輸入輸出驗證只有這一份。
export async function runAction(
  registry: readonly AnyAction[],
  name: string,
  raw: unknown,
  ctx: Ctx,
): Promise<ActionResult> {
  const action = registry.find((a) => a.name === name);
  if (!action) return { ok: false, code: "not_found", error: `Unknown action: ${name}` };
  if (!allowed(ctx.actor, action)) {
    return { ok: false, code: "forbidden", error: `${ctx.actor.id} (${ctx.actor.role}) cannot use ${name}` };
  }
  if (action.kind === "write" && ctx.env.ALLOW_WRITES !== "true") {
    return {
      ok: false,
      code: "writes_disabled",
      error: "Writes are disabled. Set ALLOW_WRITES=true only after Meta app permissions and approval flow are verified.",
    };
  }
  const parsed = action.input.safeParse(raw ?? {});
  if (!parsed.success) {
    return { ok: false, code: "invalid_input", error: "Invalid input", issues: issuesOf(parsed.error) };
  }
  let output: unknown;
  try {
    output = await action.run(parsed.data, { ...ctx, graph: ctx.graph.forClass(tokenClassOf(action)) });
  } catch (e) {
    if (e instanceof MetaGraphError) {
      return { ok: false, code: "graph_error", error: e.message, graph: { status: e.status, ...e.meta } };
    }
    return { ok: false, code: "error", error: e instanceof Error ? e.message : String(e) };
  }
  const checked = action.output.safeParse(output);
  if (!checked.success) {
    return { ok: false, code: "output_invalid", error: "Graph response did not match the output schema", issues: issuesOf(checked.error) };
  }
  if (action.kind === "write") await audit(ctx, name, checked.data);
  return { ok: true, data: checked.data as Record<string, unknown> };
}

async function audit(ctx: Ctx, action: string, result: unknown): Promise<void> {
  if (!ctx.env.DB) return;
  await ctx.env.DB.prepare("INSERT INTO audit_log (action, actor, payload_json, created_at) VALUES (?, ?, ?, ?)")
    .bind(action, ctx.actor.id, JSON.stringify(result), ctx.now().toISOString())
    .run();
}

// 從 Graph 回應只取 schema 認得的欄位；null 視同缺值，避免被當成 0 參與比對。
export function pick<S extends z.ZodObject>(schema: S, raw: unknown): Record<string, unknown> {
  const source = (raw ?? {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(schema.shape)) {
    const value = source[key];
    if (value !== undefined && value !== null) out[key] = value;
  }
  return out;
}
