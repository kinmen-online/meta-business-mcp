import { SignJWT, exportJWK, generateKeyPair } from "jose";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { authenticate } from "../src/access";
import { registry } from "../src/actions";
import type { Env } from "../src/env";
import { canUse, runAction } from "../src/kit";
import { ctxFor, fakeGraph } from "./helpers/fixtures";

const TEAM = "team.cloudflareaccess.com";
const AUD = "test-aud";
let privateKey: CryptoKey;
let jwks: { keys: unknown[] };

beforeAll(async () => {
  const pair = await generateKeyPair("RS256");
  privateKey = pair.privateKey;
  jwks = { keys: [{ ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "RS256", use: "sig" }] };
});

afterEach(() => vi.unstubAllGlobals());

function stubJwks() {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(jwks)));
}

async function accessJwt(email: string) {
  return new SignJWT({ email })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer(`https://${TEAM}`)
    .setAudience(AUD)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(privateKey);
}

const cfEnv: Env = {
  REQUIRE_CF_ACCESS: "true",
  CF_ACCESS_TEAM_DOMAIN: TEAM,
  CF_ACCESS_AUD: AUD,
  EDITOR_EMAILS: "staff@example.com",
};

function req(headers: Record<string, string>) {
  return new Request("https://w.example/mcp", { method: "POST", headers });
}

describe("authenticate under REQUIRE_CF_ACCESS", () => {
  it("CF only: a valid Access JWT for a known email becomes that employee", async () => {
    stubJwks();
    const actor = await authenticate(req({ "cf-access-jwt-assertion": await accessJwt("staff@example.com") }), cfEnv);
    expect(actor).toEqual({ id: "staff@example.com", role: "editor", auth: "cloudflare_access" });
  });

  it("CF only: no JWT and no service key is rejected", async () => {
    expect(await authenticate(req({}), cfEnv)).toBeNull();
  });

  it("service disabled: a bearer token is ignored when SERVICE_API_KEY is not set", async () => {
    expect(await authenticate(req({ authorization: "Bearer anything" }), cfEnv)).toBeNull();
  });

  it("service only: SERVICE_API_KEY authenticates as service:<label> with viewer by default", async () => {
    const env = { ...cfEnv, SERVICE_API_KEY: "svc-secret", SERVICE_API_KEY_LABEL: "muse" };
    expect(await authenticate(req({ authorization: "Bearer svc-secret" }), env)).toEqual({
      id: "service:muse",
      role: "viewer",
      auth: "service",
      tools: new Set(),
    });
    expect(await authenticate(req({ authorization: "Bearer wrong" }), env)).toBeNull();
  });

  it("both enabled: a valid JWT wins over a service key in the same request", async () => {
    stubJwks();
    const env = { ...cfEnv, SERVICE_API_KEY: "svc-secret" };
    const actor = await authenticate(
      req({ "cf-access-jwt-assertion": await accessJwt("staff@example.com"), authorization: "Bearer svc-secret" }),
      env,
    );
    expect(actor?.auth).toBe("cloudflare_access");
  });

  it("an invalid JWT falls back to the service key, not to an error", async () => {
    stubJwks();
    const env = { ...cfEnv, SERVICE_API_KEY: "svc-secret" };
    const actor = await authenticate(req({ "cf-access-jwt-assertion": "not-a-jwt", authorization: "Bearer svc-secret" }), env);
    expect(actor?.auth).toBe("service");
  });
});

describe("service actor permissions and audit", () => {
  it("a viewer service key cannot use write or admin actions", () => {
    for (const action of registry.filter((a) => a.kind !== "read")) expect(canUse("viewer", action)).toBe(false);
  });

  it("audit_log records service:<label> distinct from employee emails", async () => {
    const binds: unknown[][] = [];
    const DB = {
      prepare: () => ({ bind: (...v: unknown[]) => (binds.push(v), { run: async () => ({}) }) }),
    } as unknown as D1Database;
    const fetchFn = fakeGraph({
      [`222222222222222/feed`]: () => ({ id: "222222222222222_1" }),
      [`222222222222222_1`]: () => ({ id: "222222222222222_1", is_published: true }),
    });
    const ctx = ctxFor("editor", fetchFn, { ALLOW_WRITES: "true", DB });
    ctx.actor = { id: "service:muse", role: "editor", auth: "service" };
    await runAction(registry, "facebook_page_post", { message: "hi", confirm: true }, ctx);
    expect(binds[0]?.[1]).toBe("service:muse");
  });
});

describe("authenticate without CF Access (single owner)", () => {
  it("MCP_API_KEY still works with MCP_API_KEY_ROLE", async () => {
    const actor = await authenticate(req({ authorization: "Bearer k" }), { MCP_API_KEY: "k", MCP_API_KEY_ROLE: "admin" });
    expect(actor).toEqual({ id: "api-key", role: "admin", auth: "bearer" });
  });
});
