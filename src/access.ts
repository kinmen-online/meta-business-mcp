import { createRemoteJWKSet, jwtVerify } from "jose";
import type { Env } from "./env";
import { CONTENT_TOOLS } from "./actions/presets";
import { ROLES, type Actor, type Role } from "./kit";

function emailSet(value: string | undefined): Set<string> {
  return new Set(
    (value || "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function roleForEmail(email: string, env: Pick<Env, "ADMIN_EMAILS" | "EDITOR_EMAILS" | "VIEWER_EMAILS">): Role | null {
  const normalized = email.trim().toLowerCase();
  if (emailSet(env.ADMIN_EMAILS).has(normalized)) return "admin";
  if (emailSet(env.EDITOR_EMAILS).has(normalized)) return "editor";
  if (emailSet(env.VIEWER_EMAILS).has(normalized)) return "viewer";
  return null;
}

// API key 是共用的一把，外洩影響大，預設只給 viewer；打錯字也退回 viewer，不會意外變 admin。
export function bearerRole(env: Pick<Env, "MCP_API_KEY_ROLE">): Role {
  return parseRole(env.MCP_API_KEY_ROLE);
}

function parseRole(value: string | undefined): Role {
  const role = value?.trim().toLowerCase();
  return (ROLES as readonly string[]).includes(role ?? "") ? (role as Role) : "viewer";
}

// 逗號分隔的 tool 名稱；@content 展開成內容小編預設組合。
// 預設拒絕（#23）：沒設或空白＝這把 service key 什麼 tool 都不能用，忘了設不會變成全開。
function parseTools(value: string | undefined): ReadonlySet<string> {
  const names = (value || "").split(",").map((t) => t.trim()).filter(Boolean);
  return new Set(names.flatMap((n) => (n === "@content" ? CONTENT_TOOLS : [n])));
}

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;
let jwksTeamDomain: string | undefined;

function getJwks(teamDomain: string) {
  if (!jwks || jwksTeamDomain !== teamDomain) {
    jwks = createRemoteJWKSet(new URL(`https://${teamDomain}/cdn-cgi/access/certs`));
    jwksTeamDomain = teamDomain;
  }
  return jwks;
}

export async function actorFromCloudflareAccess(request: Request, env: Env): Promise<Actor | null> {
  const token = request.headers.get("cf-access-jwt-assertion");
  if (!token || !env.CF_ACCESS_TEAM_DOMAIN || !env.CF_ACCESS_AUD) return null;
  const { payload } = await jwtVerify(token, getJwks(env.CF_ACCESS_TEAM_DOMAIN), {
    issuer: `https://${env.CF_ACCESS_TEAM_DOMAIN}`,
    audience: env.CF_ACCESS_AUD,
  });
  const email = typeof payload.email === "string" ? payload.email : "";
  if (!email) return null;
  const role = roleForEmail(email, env);
  return role ? { id: email, role, auth: "cloudflare_access" } : null;
}

async function sameSecret(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))]);
  const x = new Uint8Array(ha);
  const y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i]! ^ y[i]!;
  return diff === 0;
}

function presentedKey(request: Request): string {
  const authorization = request.headers.get("authorization") || "";
  return authorization.startsWith("Bearer ") ? authorization.slice(7) : request.headers.get("x-api-key") || "";
}

export async function actorFromApiKey(request: Request, env: Env): Promise<Actor | null> {
  const presented = presentedKey(request);
  if (!env.MCP_API_KEY || !presented || !(await sameSecret(presented, env.MCP_API_KEY))) return null;
  return { id: "api-key", role: bearerRole(env), auth: "bearer" };
}

async function actorFromServiceKey(request: Request, env: Env): Promise<Actor | null> {
  const presented = presentedKey(request);
  if (!env.SERVICE_API_KEY || !presented || !(await sameSecret(presented, env.SERVICE_API_KEY))) return null;
  const label = (env.SERVICE_API_KEY_LABEL || "default").trim();
  return { id: `service:${label}`, role: parseRole(env.SERVICE_API_KEY_ROLE), auth: "service", tools: parseTools(env.SERVICE_API_KEY_TOOLS) };
}

const NAMED_KEY = /^SERVICE_KEY_([A-Z0-9]+)$/;

function namedServiceKeys(env: Env): Array<{ name: string; secret: string }> {
  return Object.entries(env).flatMap(([k, v]) => {
    const name = NAMED_KEY.exec(k)?.[1];
    return name && typeof v === "string" && v ? [{ name, secret: v }] : [];
  });
}

export function hasServiceKey(env: Env): boolean {
  return Boolean(env.SERVICE_API_KEY) || namedServiceKeys(env).length > 0;
}

async function actorFromNamedServiceKey(request: Request, env: Env): Promise<Actor | null> {
  const presented = presentedKey(request);
  if (!presented) return null;
  for (const { name, secret } of namedServiceKeys(env)) {
    if (await sameSecret(presented, secret)) {
      return {
        id: `service:${name.toLowerCase()}`,
        role: parseRole(env[`SERVICE_KEY_${name}_ROLE`]),
        auth: "service",
        tools: parseTools(env[`SERVICE_KEY_${name}_TOOLS`]),
      };
    }
  }
  return null;
}

async function anyServiceKey(request: Request, env: Env): Promise<Actor | null> {
  return (await actorFromServiceKey(request, env)) ?? (await actorFromNamedServiceKey(request, env));
}

// 順序：Cloudflare Access 員工身分優先；沒有或無效時才看 service key（有設才啟用）。
// 沒開 Cloudflare Access 時是單一擁有者模式，用 MCP_API_KEY。
export async function authenticate(request: Request, env: Env): Promise<Actor | null> {
  if (env.REQUIRE_CF_ACCESS === "true") {
    const employee = await actorFromCloudflareAccess(request, env).catch(() => null);
    return employee ?? (await anyServiceKey(request, env));
  }
  return (await actorFromApiKey(request, env)) ?? (await anyServiceKey(request, env));
}
