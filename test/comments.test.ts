import { describe, expect, it } from "vitest";
import { registry } from "../src/actions";
import { runAction } from "../src/kit";
import { ctxFor, fakeGraph } from "./helpers/fixtures";

const writable = { ALLOW_WRITES: "true" };
const bodyOf = (call: unknown[]) => new URLSearchParams(String((call[1] as RequestInit).body));
const posts = (fetchFn: ReturnType<typeof fakeGraph>) =>
  fetchFn.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === "POST");

describe("comment lists (M2 #13)", () => {
  it("lists Facebook comments of a post with the Page token and returns next_cursor", async () => {
    const fetchFn = fakeGraph({
      ["111_222/comments"]: () => ({
        data: [{ id: "901", message: "好喝", created_time: "2026-12-01T10:00:00+0000", from: { id: "u1", name: "客人" }, is_hidden: false, comment_count: 2 }],
        paging: { cursors: { after: "N" }, next: "https://graph.facebook.com/next" },
      }),
    });
    const result = await runAction(registry, "facebook_comments_list", { post_id: "111_222", limit: 5 }, ctxFor("viewer", fetchFn));
    expect(result).toEqual({
      ok: true,
      data: { items: [{ id: "901", message: "好喝", created_time: "2026-12-01T10:00:00+0000", from_name: "客人", is_hidden: false, reply_count: 2 }], next_cursor: "N" },
    });
    const url = new URL(String(fetchFn.mock.calls.at(-1)![0]));
    expect(url.searchParams.get("limit")).toBe("5");
  });

  it("lists Instagram comments of a media", async () => {
    const fetchFn = fakeGraph({
      ["179/comments"]: () => ({ data: [{ id: "801", text: "讚", timestamp: "2026-12-01T10:00:00+0000", username: "guest", hidden: true, like_count: 1 }] }),
    });
    const result = await runAction(registry, "instagram_comments_list", { media_id: "179" }, ctxFor("viewer", fetchFn));
    expect(result).toEqual({
      ok: true,
      data: { items: [{ id: "801", text: "讚", timestamp: "2026-12-01T10:00:00+0000", username: "guest", hidden: true, like_count: 1 }], next_cursor: null },
    });
  });
});

describe("comment hide/unhide (M2 #13)", () => {
  it("hides a Facebook comment with is_hidden=true and confirms by readback", async () => {
    const fetchFn = fakeGraph({ ["901"]: (_u, init) => (init?.method === "POST" ? { success: true } : { id: "901", is_hidden: true }) });
    const result = await runAction(registry, "facebook_comment_hide", { comment_id: "901", hidden: true, confirm: true }, ctxFor("editor", fetchFn, writable));
    expect(result).toEqual({ ok: true, data: { comment_id: "901", hidden: true } });
    expect(bodyOf(posts(fetchFn)[0]!).get("is_hidden")).toBe("true");
  });

  it("unhides an Instagram comment with hide=false and confirms by readback", async () => {
    const fetchFn = fakeGraph({ ["801"]: (_u, init) => (init?.method === "POST" ? { success: true } : { id: "801", hidden: false }) });
    const result = await runAction(registry, "instagram_comment_hide", { comment_id: "801", hidden: false, confirm: true }, ctxFor("editor", fetchFn, writable));
    expect(result).toEqual({ ok: true, data: { comment_id: "801", hidden: false } });
    expect(bodyOf(posts(fetchFn)[0]!).get("hide")).toBe("false");
  });

  // 讀回跟要求不符就照實回報，不要假裝成功。
  it("reports the read-back state when it differs from the request", async () => {
    const fetchFn = fakeGraph({ ["902"]: (_u, init) => (init?.method === "POST" ? { success: true } : { id: "902", is_hidden: false }) });
    const result = await runAction(registry, "facebook_comment_hide", { comment_id: "902", hidden: true, confirm: true }, ctxFor("editor", fetchFn, writable));
    expect(result).toEqual({ ok: true, data: { comment_id: "902", hidden: false } });
  });

  it("a viewer cannot hide comments", async () => {
    const fetchFn = fakeGraph({});
    for (const name of ["facebook_comment_hide", "instagram_comment_hide"]) {
      const result = await runAction(registry, name, { comment_id: "901", hidden: true, confirm: true }, ctxFor("viewer", fetchFn, writable));
      expect(result).toMatchObject({ ok: false });
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("comment replies read back (M2 #13)", () => {
  it("Facebook reply returns the new id and the read-back message", async () => {
    const fetchFn = fakeGraph({ ["901/comments"]: () => ({ id: "701" }), ["701"]: () => ({ id: "701", message: "謝謝" }) });
    const result = await runAction(registry, "facebook_comment_reply", { comment_id: "901", message: "謝謝", confirm: true }, ctxFor("editor", fetchFn, writable));
    expect(result).toEqual({ ok: true, data: { id: "701", verified: true } });
  });

  it("Instagram reply is unverified (not failed) when readback fails", async () => {
    const fetchFn = fakeGraph({ ["801/replies"]: () => ({ id: "702" }) });
    const result = await runAction(registry, "instagram_comment_reply", { comment_id: "801", message: "謝謝", confirm: true }, ctxFor("editor", fetchFn, writable));
    expect(result).toEqual({ ok: true, data: { id: "702", verified: false } });
  });
});
