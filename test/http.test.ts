import { describe, expect, it } from "vitest";
import { handleRequest } from "../src/mcp";
import { env } from "./helpers/fixtures";

describe("HTTP surface", () => {
  it("/health reports booleans only and never secret values", async () => {
    const res = await handleRequest(new Request("https://w.example/health"), env);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain(env.META_ACCESS_TOKEN);
    expect(text).not.toContain(env.MCP_API_KEY);
    expect(JSON.parse(text)).toMatchObject({ ok: true, mode: "read_only" });
  });

  it("/mcp without a key is 401", async () => {
    const res = await handleRequest(new Request("https://w.example/mcp", { method: "POST" }), env);
    expect(res.status).toBe(401);
  });

  it("/mcp with a wrong key is 401", async () => {
    const res = await handleRequest(
      new Request("https://w.example/mcp", { method: "POST", headers: { authorization: "Bearer nope" } }),
      env,
    );
    expect(res.status).toBe(401);
  });

  it("/mcp under REQUIRE_CF_ACCESS rejects requests without an Access JWT even with the API key", async () => {
    const res = await handleRequest(
      new Request("https://w.example/mcp", { method: "POST", headers: { authorization: `Bearer ${env.MCP_API_KEY}` } }),
      { ...env, REQUIRE_CF_ACCESS: "true", CF_ACCESS_TEAM_DOMAIN: "t.cloudflareaccess.com", CF_ACCESS_AUD: "aud" },
    );
    expect(res.status).toBe(401);
  });

  it("unknown paths are 404", async () => {
    const res = await handleRequest(new Request("https://w.example/nope"), env);
    expect(res.status).toBe(404);
  });
});
