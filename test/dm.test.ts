import { describe, expect, it } from "vitest";
import { CONTENT_TOOLS, registry } from "../src/actions";
import { canUse, runAction } from "../src/kit";
import { ctxFor, env, fakeGraph } from "./helpers/fixtures";

const PAGE = env.FACEBOOK_PAGE_ID!;
const writable = { ALLOW_WRITES: "true" };
const IGSID = "9001";

describe("instagram_conversation_messages (M3 #14)", () => {
  it("reads one tester conversation by IGSID with the Page token", async () => {
    const fetchFn = fakeGraph({
      [`${PAGE}/conversations`]: () => ({
        data: [
          {
            id: "c1",
            updated_time: "2026-12-13T01:00:00+0000",
            messages: { data: [{ id: "m1", created_time: "2026-12-13T01:00:00+0000", from: { id: IGSID, username: "tester" }, message: "Test test" }] },
          },
        ],
      }),
    });
    const result = await runAction(registry, "instagram_conversation_messages", { user_id: IGSID, limit: 5 }, ctxFor("editor", fetchFn));
    expect(result).toEqual({
      ok: true,
      data: { conversation_id: "c1", messages: [{ id: "m1", created_time: "2026-12-13T01:00:00+0000", from_id: IGSID, from_username: "tester", text: "Test test" }] },
    });
    const url = new URL(String(fetchFn.mock.calls.at(-1)![0]));
    expect(url.searchParams.get("platform")).toBe("instagram");
    expect(url.searchParams.get("user_id")).toBe(IGSID);
    expect(url.searchParams.get("fields")).toContain("messages.limit(5)");
  });

  it("returns an empty result when there is no conversation with that user", async () => {
    const fetchFn = fakeGraph({ [`${PAGE}/conversations`]: () => ({ data: [] }) });
    const result = await runAction(registry, "instagram_conversation_messages", { user_id: IGSID }, ctxFor("editor", fetchFn));
    expect(result).toEqual({ ok: true, data: { conversation_id: null, messages: [] } });
  });

  it("inbox reads need editor: a viewer is refused before calling Meta", async () => {
    const fetchFn = fakeGraph({});
    const result = await runAction(registry, "instagram_conversation_messages", { user_id: IGSID }, ctxFor("viewer", fetchFn));
    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(canUse("viewer", registry.find((a) => a.name === "instagram_conversation_messages")!)).toBe(false);
  });
});

describe("instagram_message_send (M3 #14)", () => {
  it("sends the exact text to the IGSID through the Page and returns only ids", async () => {
    let body: URLSearchParams | undefined;
    const fetchFn = fakeGraph({
      [`${PAGE}/messages`]: (_u, init) => {
        body = new URLSearchParams(String(init?.body));
        return { recipient_id: IGSID, message_id: "mid.1" };
      },
    });
    const result = await runAction(registry, "instagram_message_send", { recipient_id: IGSID, text: "【測試】收到", confirm: true }, ctxFor("editor", fetchFn, writable));
    expect(result).toEqual({ ok: true, data: { recipient_id: IGSID, message_id: "mid.1" } });
    expect(JSON.parse(body!.get("recipient")!)).toEqual({ id: IGSID });
    expect(JSON.parse(body!.get("message")!)).toEqual({ text: "【測試】收到" });
    // 審計記的是輸出；輸出不能含訊息內文。
    expect(JSON.stringify(result)).not.toContain("收到");
  });

  it("needs confirm, writes enabled, and editor", async () => {
    const fetchFn = fakeGraph({});
    expect(await runAction(registry, "instagram_message_send", { recipient_id: IGSID, text: "x" }, ctxFor("editor", fetchFn, writable))).toMatchObject({ ok: false, code: "invalid_input" });
    expect(await runAction(registry, "instagram_message_send", { recipient_id: IGSID, text: "x", confirm: true }, ctxFor("editor", fetchFn))).toMatchObject({ ok: false, code: "writes_disabled" });
    expect(await runAction(registry, "instagram_message_send", { recipient_id: IGSID, text: "x", confirm: true }, ctxFor("viewer", fetchFn, writable))).toMatchObject({ ok: false, code: "forbidden" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("DM tools are not in the content-agent preset", () => {
    expect(CONTENT_TOOLS).not.toContain("instagram_message_send");
    expect(CONTENT_TOOLS).not.toContain("instagram_conversation_messages");
  });
});
