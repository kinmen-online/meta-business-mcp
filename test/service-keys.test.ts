import { describe, expect, it } from "vitest";
import { authenticate } from "../src/access";
import type { Env } from "../src/env";
import { handleRequest } from "../src/mcp";
import { env } from "./helpers/fixtures";

// 多把 service key：每把各自 SERVICE_KEY_<NAME>（secret）＋ _ROLE ＋ _TOOLS，撤一把不影響另一把。
const bearer = (key: string) => new Request("https://w.example/mcp", { method: "POST", headers: { authorization: `Bearer ${key}` } });

const multi: Env = {
  ...env,
  SERVICE_KEY_BACKOFFICE: "test-backoffice-key",
  SERVICE_KEY_BACKOFFICE_TOOLS: "facebook_page_insights, instagram_media_list",
  SERVICE_KEY_CONTENT: "test-content-key",
  SERVICE_KEY_CONTENT_ROLE: "editor",
  SERVICE_KEY_CONTENT_TOOLS: "@content",
};

describe("named service keys", () => {
  it("each key authenticates as service:<name> with its own role and tools", async () => {
    const backoffice = await authenticate(bearer("test-backoffice-key"), multi);
    expect(backoffice).toEqual({
      id: "service:backoffice",
      role: "viewer",
      auth: "service",
      tools: new Set(["facebook_page_insights", "instagram_media_list"]),
    });
    const content = await authenticate(bearer("test-content-key"), multi);
    expect(content).toMatchObject({ id: "service:content", role: "editor", auth: "service" });
    expect(content!.tools!.has("facebook_page_post")).toBe(true);
  });

  it("denies every tool when _TOOLS is missing, and defaults to viewer", async () => {
    const actor = await authenticate(bearer("k1"), { ...env, SERVICE_KEY_NEW: "k1" });
    expect(actor).toEqual({ id: "service:new", role: "viewer", auth: "service", tools: new Set() });
  });

  it("a role or tools value is never accepted as a key", async () => {
    for (const value of ["editor", "facebook_page_insights, instagram_media_list", "@content"]) {
      expect(await authenticate(bearer(value), multi), value).toBeNull();
    }
  });

  it("ignores empty secrets and names with underscores or lowercase", async () => {
    const e = { ...env, SERVICE_KEY_EMPTY: "", SERVICE_KEY_BACK_OFFICE: "k2", SERVICE_KEY_lower: "k3" } as Env;
    expect(await authenticate(bearer(""), e)).toBeNull();
    expect(await authenticate(bearer("k2"), e)).toBeNull();
    expect(await authenticate(bearer("k3"), e)).toBeNull();
  });

  it("wrong keys are rejected and the legacy SERVICE_API_KEY still works next to named keys", async () => {
    expect(await authenticate(bearer("nope"), multi)).toBeNull();
    const legacy = await authenticate(bearer("legacy-key"), { ...multi, SERVICE_API_KEY: "legacy-key", SERVICE_API_KEY_LABEL: "agent" });
    expect(legacy).toMatchObject({ id: "service:agent", auth: "service" });
  });

  it("revoking one key leaves the other working", async () => {
    const { SERVICE_KEY_CONTENT: _revoked, ...rest } = multi;
    expect(await authenticate(bearer("test-content-key"), rest)).toBeNull();
    expect(await authenticate(bearer("test-backoffice-key"), rest)).toMatchObject({ id: "service:backoffice" });
  });

  it("also works when Cloudflare Access is required (agents cannot log in)", async () => {
    const e = { ...multi, REQUIRE_CF_ACCESS: "true", CF_ACCESS_TEAM_DOMAIN: "t.cloudflareaccess.com", CF_ACCESS_AUD: "aud" };
    expect(await authenticate(bearer("test-backoffice-key"), e)).toMatchObject({ id: "service:backoffice" });
  });

  it("a Worker with only named keys is configured (401 without a key, not 503)", async () => {
    const { MCP_API_KEY: _none, ...base } = multi;
    const res = await handleRequest(new Request("https://w.example/mcp", { method: "POST" }), base);
    expect(res.status).toBe(401);
  });
});
