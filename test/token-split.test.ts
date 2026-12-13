import { beforeEach, describe, expect, it } from "vitest";
import { registry } from "../src/actions";
import { healthOf } from "../src/actions/overview";
import { resetPageTokenCache } from "../src/graph";
import { runAction, tokenClassOf } from "../src/kit";
import { ctxFor, env, fakeGraph } from "./helpers/fixtures";

// #15：讀取、發文、私訊可以各用一把權限較小的 token；沒設專用 token 時沿用 META_ACCESS_TOKEN，
// 一鍵部署的人只要一把就能用。
const PAGE = env.FACEBOOK_PAGE_ID!;
const CONTENT = "test-content-token-should-never-leak";
const INBOX = "test-inbox-token-should-never-leak";
const writable = { ALLOW_WRITES: "true" };

const bearerOf = (call: unknown[]) => new Headers((call[1] as RequestInit).headers).get("authorization");
// 用 system token 的那次呼叫＝換 Page token：GET /{page}?fields=access_token
const exchangeCalls = (f: ReturnType<typeof fakeGraph>) =>
  f.mock.calls.filter((c) => new URL(String(c[0])).searchParams.get("fields") === "access_token");

describe("token classes (#15)", () => {
  beforeEach(() => resetPageTokenCache());

  it("reads use META_ACCESS_TOKEN, writes use META_CONTENT_TOKEN, DMs use META_INBOX_TOKEN", () => {
    const byName = (n: string) => tokenClassOf(registry.find((a) => a.name === n)!);
    expect(byName("facebook_page_posts")).toBe("read");
    expect(byName("facebook_page_post")).toBe("content");
    expect(byName("instagram_comment_reply")).toBe("content");
    expect(byName("instagram_conversation_messages")).toBe("inbox");
    expect(byName("instagram_message_send")).toBe("inbox");
    // 私訊以外，寫入一律是 content；讀取與管理一律是 read。
    for (const a of registry.filter((a) => !a.name.includes("message"))) {
      expect(tokenClassOf(a), a.name).toBe(a.kind === "write" ? "content" : "read");
    }
  });

  it("a write exchanges the Page token with META_CONTENT_TOKEN when set", async () => {
    const fetchFn = fakeGraph({ [`${PAGE}/feed`]: () => ({ id: `${PAGE}_1` }), [`${PAGE}_1`]: () => ({ is_published: false }) });
    const ctx = ctxFor("editor", fetchFn, { ...writable, META_CONTENT_TOKEN: CONTENT });
    const result = await runAction(registry, "facebook_page_post", { message: "x", published: false, confirm: true }, ctx);
    expect(result).toMatchObject({ ok: true });
    expect(exchangeCalls(fetchFn).map(bearerOf)).toEqual([`Bearer ${CONTENT}`]);
  });

  it("a read still uses META_ACCESS_TOKEN even when the other tokens are set", async () => {
    const fetchFn = fakeGraph({ [`${PAGE}/posts`]: () => ({ data: [] }) });
    const ctx = ctxFor("viewer", fetchFn, { META_CONTENT_TOKEN: CONTENT, META_INBOX_TOKEN: INBOX });
    await runAction(registry, "facebook_page_posts", {}, ctx);
    expect(exchangeCalls(fetchFn).map(bearerOf)).toEqual([`Bearer ${env.META_ACCESS_TOKEN}`]);
  });

  it("a DM send uses META_INBOX_TOKEN, not the content token", async () => {
    const fetchFn = fakeGraph({ [`${PAGE}/messages`]: () => ({ recipient_id: "9001", message_id: "mid.1" }) });
    const ctx = ctxFor("editor", fetchFn, { ...writable, META_CONTENT_TOKEN: CONTENT, META_INBOX_TOKEN: INBOX });
    await runAction(registry, "instagram_message_send", { recipient_id: "9001", text: "x", confirm: true }, ctx);
    expect(exchangeCalls(fetchFn).map(bearerOf)).toEqual([`Bearer ${INBOX}`]);
  });

  it("without dedicated tokens everything falls back to META_ACCESS_TOKEN", async () => {
    const fetchFn = fakeGraph({ [`${PAGE}/messages`]: () => ({ recipient_id: "9001", message_id: "mid.1" }) });
    await runAction(registry, "instagram_message_send", { recipient_id: "9001", text: "x", confirm: true }, ctxFor("editor", fetchFn, writable));
    expect(exchangeCalls(fetchFn).map(bearerOf)).toEqual([`Bearer ${env.META_ACCESS_TOKEN}`]);
  });

  it("redacts a dedicated token from Meta error messages", async () => {
    const fetchFn = fakeGraph({
      [`${PAGE}?access_token`]: () => ({ error: { message: `bad token ${CONTENT}`, code: 190 } }),
    });
    const ctx = ctxFor("editor", fetchFn, { ...writable, META_CONTENT_TOKEN: CONTENT });
    const result = await runAction(registry, "facebook_page_post", { message: "x", confirm: true }, ctx);
    expect(result).toMatchObject({ ok: false, code: "graph_error" });
    expect(JSON.stringify(result)).not.toContain(CONTENT);
  });

  it("the meta_health tool returns the token flags through its output schema", async () => {
    const result = await runAction(registry, "meta_health", {}, ctxFor("admin", fakeGraph({}), { META_CONTENT_TOKEN: CONTENT }));
    expect(result).toMatchObject({ ok: true, data: { configured: { meta_content_token: true, meta_inbox_token: false } } });
  });

  it("/health says which dedicated tokens are set, never their values", () => {
    const h = healthOf({ ...env, META_INBOX_TOKEN: INBOX }, "v24.0");
    expect(h.configured).toMatchObject({ meta_content_token: false, meta_inbox_token: true });
    expect(JSON.stringify(h)).not.toContain(INBOX);
  });
});
