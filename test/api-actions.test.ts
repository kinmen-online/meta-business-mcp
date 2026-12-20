import { describe, expect, it } from "vitest";
import { handleRequest } from "../src/mcp";
import type { Env } from "../src/env";
import { env, fakeGraph } from "./helpers/fixtures";

// 給其他 Worker（例如營運後台）用的普通 JSON 入口：和 /mcp 共用同一份權限、白名單、寫入開關。
const IG = env.INSTAGRAM_USER_ID!;
const graph = fakeGraph({ [IG]: () => ({ id: IG, username: "example.business", followers_count: 1234 }) });

function post(name: string, body: unknown, key: string | null = env.MCP_API_KEY!, e: Env = env, raw?: string) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (key) headers.authorization = `Bearer ${key}`;
  const request = new Request(`https://w.example/api/actions/${name}`, { method: "POST", headers, body: raw ?? JSON.stringify(body) });
  return handleRequest(request, e, undefined, graph as typeof fetch);
}

describe("POST /api/actions/:name", () => {
  it("runs a read action and returns plain JSON", async () => {
    const res = await post("instagram_profile", {});
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, data: { id: IG, username: "example.business", followers_count: 1234 } });
  });

  it("treats an empty body as no input", async () => {
    const res = await post("instagram_profile", undefined, env.MCP_API_KEY!, env, "");
    expect(res.status).toBe(200);
  });

  it("needs a key like /mcp does", async () => {
    expect((await post("instagram_profile", {}, null)).status).toBe(401);
    expect((await post("instagram_profile", {}, "wrong")).status).toBe(401);
  });

  it("only accepts POST", async () => {
    const res = await handleRequest(
      new Request("https://w.example/api/actions/instagram_profile", { headers: { authorization: `Bearer ${env.MCP_API_KEY}` } }),
      env,
    );
    expect(res.status).toBe(405);
  });

  it("maps action failures to HTTP status codes", async () => {
    expect((await post("no_such_action", {})).status).toBe(404);
    expect((await post("facebook_comment_hide", { comment_id: "1_2", hidden: true, confirm: true })).status).toBe(403);
    const editor = { ...env, MCP_API_KEY_ROLE: "editor" };
    const disabled = await post("facebook_comment_hide", { comment_id: "1_2", hidden: true, confirm: true }, env.MCP_API_KEY!, editor);
    expect(disabled.status).toBe(403);
    expect(await disabled.json()).toMatchObject({ ok: false, code: "writes_disabled" });
    expect((await post("instagram_profile", { unexpected: 1 })).status).toBe(400);
  });

  it("rejects a body that is not JSON", async () => {
    const res = await post("instagram_profile", undefined, env.MCP_API_KEY!, env, "{not json");
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, code: "invalid_input" });
  });

  it("enforces the service key tool allowlist", async () => {
    const svc = { ...env, SERVICE_API_KEY: "test-svc-key", SERVICE_API_KEY_TOOLS: "facebook_page_posts" };
    const res = await post("instagram_profile", {}, "test-svc-key", svc);
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("never echoes the Meta token", async () => {
    const res = await post("instagram_profile", {});
    expect(await res.text()).not.toContain(env.META_ACCESS_TOKEN);
  });
});
