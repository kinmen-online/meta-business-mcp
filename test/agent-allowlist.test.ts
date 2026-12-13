import { describe, expect, it } from "vitest";
import { authenticate } from "../src/access";
import { CONTENT_TOOLS, registry } from "../src/actions";
import type { Env } from "../src/env";
import { allowed, runAction, type Actor } from "../src/kit";
import { createServer } from "../src/mcp";
import { ctxFor, env, fakeGraph } from "./helpers/fixtures";

const svcEnv: Env = { ...env, SERVICE_API_KEY: "test-svc-secret-key", SERVICE_API_KEY_LABEL: "editor-agent", SERVICE_API_KEY_ROLE: "editor" };
const bearer = (key: string) => new Request("https://w.example/mcp", { method: "POST", headers: { authorization: `Bearer ${key}` } });

describe("service key tool allowlist (agent as a tool user)", () => {
  it("deny by default: no or empty SERVICE_API_KEY_TOOLS gives the service key no tools (#23)", async () => {
    for (const value of [undefined, "", " , "]) {
      const { SERVICE_API_KEY_TOOLS: _unused, ...base } = svcEnv;
      const actor = await authenticate(bearer("test-svc-secret-key"), value === undefined ? base : { ...base, SERVICE_API_KEY_TOOLS: value });
      expect(actor).toMatchObject({ id: "service:editor-agent", role: "editor", auth: "service" });
      expect([...actor!.tools!]).toEqual([]);
      for (const a of registry) expect(allowed(actor!, a)).toBe(false);
    }
  });

  it("the shared MCP_API_KEY is not affected by the service allowlist", async () => {
    const actor = await authenticate(bearer(env.MCP_API_KEY!), { ...svcEnv, SERVICE_API_KEY_TOOLS: "meta_business_overview" });
    expect(actor!.auth).toBe("bearer");
    expect(actor!.tools).toBeUndefined();
  });

  it("an explicit list limits the service actor to those tools", async () => {
    const actor = await authenticate(bearer("test-svc-secret-key"), { ...svcEnv, SERVICE_API_KEY_TOOLS: "meta_business_overview, facebook_page_post" });
    expect([...actor!.tools!].sort()).toEqual(["facebook_page_post", "meta_business_overview"]);
  });

  it("@content expands to the content preset and can be combined with names", async () => {
    const actor = await authenticate(bearer("test-svc-secret-key"), { ...svcEnv, SERVICE_API_KEY_TOOLS: "@content,instagram_media_delete" });
    expect([...actor!.tools!].sort()).toEqual([...CONTENT_TOOLS, "instagram_media_delete"].sort());
  });

  it("the allowlist never raises a role: a viewer key listing a write tool still cannot write", async () => {
    const actor: Actor = { id: "service:x", role: "viewer", auth: "service", tools: new Set(["facebook_page_post"]) };
    const post = registry.find((a) => a.name === "facebook_page_post")!;
    expect(allowed(actor, post)).toBe(false);
  });

  it("runAction refuses a tool outside the allowlist before calling Meta", async () => {
    const fetchFn = fakeGraph({});
    const ctx = { ...ctxFor("editor", fetchFn, { ALLOW_WRITES: "true" }), actor: { id: "service:x", role: "editor" as const, auth: "service" as const, tools: new Set(["meta_business_overview"]) } };
    const result = await runAction(registry, "instagram_media_delete", { media_id: "17999", confirm: true }, ctx);
    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("tools/list only shows allowed tools", () => {
    const server = createServer({ ...env, ALLOW_WRITES: "true" }, { id: "service:x", role: "editor", auth: "service", tools: new Set(["meta_business_overview", "facebook_page_post"]) });
    const names = Object.keys((server as unknown as { _registeredTools: Record<string, unknown> })._registeredTools).sort();
    expect(names).toEqual(["facebook_page_post", "meta_business_overview"]);
  });
});

describe("CONTENT_TOOLS preset", () => {
  it("contains every read tool, content writes, and no inbox, webhook, admin, or delete tools", () => {
    const byName = new Map(registry.map((a) => [a.name, a]));
    for (const name of CONTENT_TOOLS) expect(byName.has(name)).toBe(true);
    // 私訊讀取有 minRole（個資），刻意不進內容組合。
    for (const a of registry.filter((a) => a.kind === "read" && !a.minRole)) expect(CONTENT_TOOLS).toContain(a.name);
    for (const name of CONTENT_TOOLS) {
      expect(byName.get(name)!.kind).not.toBe("admin");
      expect(name).not.toMatch(/delete|message|conversation|webhook/);
    }
    for (const w of ["facebook_page_post", "instagram_publish", "instagram_carousel_publish", "facebook_comment_reply", "instagram_comment_reply", "facebook_comment_hide", "instagram_comment_hide"]) {
      expect(CONTENT_TOOLS).toContain(w);
    }
  });
});
