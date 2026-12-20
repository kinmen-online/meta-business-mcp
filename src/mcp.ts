import { d1WebhookStore, handleWebhook } from "./webhook";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { authenticate, hasServiceKey } from "./access";
import { registry } from "./actions";
import { healthOf } from "./actions/overview";
import { dataDeletionPage, privacyPage } from "./privacy";
import type { Env } from "./env";
import { GraphClient } from "./graph";
import { allowed, runAction, type ActionResult, type Actor, type Ctx } from "./kit";

export function createServer(env: Env, actor: Actor, fetchFn: typeof fetch = fetch) {
  const ctx: Ctx = { env, graph: new GraphClient(env, fetchFn), now: () => new Date(), actor };
  const server = new McpServer({ name: "meta-business-mcp", version: "0.3.0" });

  // 只列出這個角色能用的 tool；runAction 仍會再檢查一次，避免日後有別的入口繞過。
  for (const action of registry.filter((a) => allowed(actor, a))) {
    server.registerTool(
      action.name,
      {
        title: action.title,
        description: action.description,
        inputSchema: action.input,
        outputSchema: action.output,
        annotations: { readOnlyHint: action.kind !== "write", destructiveHint: action.kind === "write" },
      },
      async (input: unknown) => {
        const result = await runAction(registry, action.name, input, ctx);
        if (result.ok) {
          return { content: [{ type: "text" as const, text: JSON.stringify(result.data, null, 2) }], structuredContent: result.data };
        }
        return { isError: true, content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
      },
    );
  }
  return server;
}

const STATUS: Record<Extract<ActionResult, { ok: false }>["code"], number> = {
  not_found: 404,
  forbidden: 403,
  writes_disabled: 403,
  invalid_input: 400,
  graph_error: 502,
  output_invalid: 502,
  error: 500,
};

// 給其他 Worker 用的普通 JSON 入口（不必實作 MCP 協定）；權限、白名單、寫入開關都在 runAction 裡，跟 /mcp 同一份。
async function handleActionApi(request: Request, env: Env, actor: Actor, name: string, fetchFn: typeof fetch): Promise<Response> {
  if (request.method !== "POST") return Response.json({ ok: false, code: "method_not_allowed", error: "Use POST" }, { status: 405, headers: { allow: "POST" } });
  const text = await request.text();
  let input: unknown = {};
  if (text.trim()) {
    try {
      input = JSON.parse(text);
    } catch {
      return Response.json({ ok: false, code: "invalid_input", error: "Body must be JSON" }, { status: 400 });
    }
  }
  const ctx: Ctx = { env, graph: new GraphClient(env, fetchFn), now: () => new Date(), actor };
  const result = await runAction(registry, name, input, ctx);
  return Response.json(result, { status: result.ok ? 200 : STATUS[result.code] });
}

export async function handleRequest(request: Request, env: Env, ctx?: ExecutionContext, fetchFn: typeof fetch = fetch): Promise<Response> {
  const url = new URL(request.url);

  if (url.pathname === "/health") {
    try {
      return Response.json(healthOf(env, new GraphClient(env).version()));
    } catch {
      return Response.json({ ok: false, error: "invalid_configuration" }, { status: 500 });
    }
  }

  // Meta App 設定要填公開網址，所以不經 MCP 驗證。
  if (url.pathname === "/privacy") return privacyPage(env);
  if (url.pathname === "/data-deletion") return dataDeletionPage(env);

  // Meta 伺服器無法帶 MCP key 或 Access JWT；這條路徑靠 App Secret 簽章驗證。
  if (url.pathname === "/webhooks/meta") return handleWebhook(request, env, d1WebhookStore(env.DB));

  const apiAction = /^\/api\/actions\/([a-z0-9_]+)$/.exec(url.pathname)?.[1];
  if (url.pathname !== "/mcp" && !apiAction) return Response.json({ error: "not_found" }, { status: 404 });

  if (env.REQUIRE_CF_ACCESS !== "true" && !env.MCP_API_KEY && !hasServiceKey(env)) {
    return Response.json({ error: "MCP_API_KEY secret is not configured" }, { status: 503 });
  }
  const actor = await authenticate(request, env);
  if (!actor) {
    const error = env.REQUIRE_CF_ACCESS === "true" ? "cloudflare_access_required" : "unauthorized";
    return Response.json({ error }, { status: 401, headers: { "www-authenticate": "Bearer" } });
  }

  if (apiAction) return handleActionApi(request, env, actor, apiAction, fetchFn);

  const handler = createMcpHandler(() => createServer(env, actor, fetchFn));
  return handler(request, env, ctx as ExecutionContext);
}
