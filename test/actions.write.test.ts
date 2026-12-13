import { describe, expect, it, vi } from "vitest";
import { registry } from "../src/actions";
import { runAction } from "../src/kit";
import { ctxFor, env, fakeGraph } from "./helpers/fixtures";

const IG = env.INSTAGRAM_USER_ID!;
const PAGE = env.FACEBOOK_PAGE_ID!;
const writable = { ALLOW_WRITES: "true" };

describe("write actions (still disabled by default in M1)", () => {
  it("rejects writes without confirm=true even when writes are allowed", async () => {
    const fetchFn = fakeGraph({});
    const result = await runAction(registry, "facebook_page_post", { message: "hi", confirm: false }, ctxFor("editor", fetchFn, writable));
    expect(result).toMatchObject({ ok: false, code: "invalid_input" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("posts to the Page feed when allowed and confirmed, then reads the post back", async () => {
    const fetchFn = fakeGraph({
      [`${PAGE}/feed`]: () => ({ id: `${PAGE}_9` }),
      [`${PAGE}_9`]: () => ({ id: `${PAGE}_9`, is_published: true, permalink_url: "https://www.facebook.com/p/9" }),
    });
    const result = await runAction(registry, "facebook_page_post", { message: "今晚見", confirm: true }, ctxFor("editor", fetchFn, writable));
    expect(result).toEqual({ ok: true, data: { id: `${PAGE}_9`, is_published: true, permalink_url: "https://www.facebook.com/p/9" } });
    const post = fetchFn.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === "POST");
    expect(new URLSearchParams(String((post![1] as RequestInit).body)).has("published")).toBe(false);
  });

  // 貼文已建立就不能回報失敗，否則呼叫端會重試而重複發文，審計也記不到。
  it("still returns the created id when the readback fails", async () => {
    const fetchFn = fakeGraph({ [`${PAGE}/feed`]: () => ({ id: `${PAGE}_11` }) });
    const result = await runAction(registry, "facebook_page_post", { message: "hi", confirm: true }, ctxFor("editor", fetchFn, writable));
    expect(result).toEqual({ ok: true, data: { id: `${PAGE}_11`, is_published: null } });
  });

  // 未發佈貼文只有粉專管理者看得到，用來在真帳號上測發文而不讓粉絲看到。
  it("creates an unpublished Page post with published=false and reports is_published=false", async () => {
    const fetchFn = fakeGraph({
      [`${PAGE}/feed`]: () => ({ id: `${PAGE}_10` }),
      [`${PAGE}_10`]: () => ({ id: `${PAGE}_10`, is_published: false }),
    });
    const result = await runAction(
      registry,
      "facebook_page_post",
      { message: "測試", published: false, confirm: true },
      ctxFor("editor", fetchFn, writable),
    );
    expect(result).toEqual({ ok: true, data: { id: `${PAGE}_10`, is_published: false } });
    const post = fetchFn.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === "POST");
    expect(new URLSearchParams(String((post![1] as RequestInit).body)).get("published")).toBe("false");
  });

  it("creates then publishes an Instagram container", async () => {
    const fetchFn = fakeGraph({
      [`${IG}/media`]: () => ({ id: "container-id" }),
      [`${IG}/media_publish`]: () => ({ id: "media-id" }),
    });
    const result = await runAction(
      registry,
      "instagram_publish",
      { image_url: "https://example.com/a.jpg", caption: "夜晚的店", confirm: true },
      ctxFor("editor", fetchFn, writable),
    );
    expect(result).toEqual({ ok: true, data: { container_id: "container-id", media_id: "media-id" } });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("instagram_publish needs exactly one of image_url or video_url", async () => {
    const result = await runAction(
      registry,
      "instagram_publish",
      { image_url: "https://example.com/a.jpg", video_url: "https://example.com/a.mp4", confirm: true },
      ctxFor("editor", fakeGraph({}), writable),
    );
    expect(result).toMatchObject({ ok: false, code: "invalid_input" });
  });
});

describe("Instagram story and delete (M2 #13)", () => {
  it("publishes an image as a story with media_type=STORIES", async () => {
    const fetchFn = fakeGraph({
      [`${IG}/media`]: () => ({ id: "story-container" }),
      [`${IG}/media_publish`]: () => ({ id: "story-media" }),
    });
    const result = await runAction(
      registry,
      "instagram_publish",
      { image_url: "https://example.com/s.jpg", as_story: true, confirm: true },
      ctxFor("editor", fetchFn, writable),
    );
    expect(result).toEqual({ ok: true, data: { container_id: "story-container", media_id: "story-media" } });
    const create = fetchFn.mock.calls.find((c) => String(c[0]).endsWith(`${IG}/media`));
    const body = new URLSearchParams(String((create![1] as RequestInit).body));
    expect(body.get("media_type")).toBe("STORIES");
    expect(body.get("image_url")).toBe("https://example.com/s.jpg");
  });

  // 限動不吃 caption；收下卻被 Graph 默默丟掉，會讓人以為文字有發出去。
  it("rejects a caption on a story", async () => {
    const fetchFn = fakeGraph({});
    const result = await runAction(
      registry,
      "instagram_publish",
      { image_url: "https://example.com/s.jpg", as_story: true, caption: "x", confirm: true },
      ctxFor("editor", fetchFn, writable),
    );
    expect(result).toMatchObject({ ok: false, code: "invalid_input" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("deletes Instagram media and confirms by reading it back", async () => {
    const fetchFn = fakeGraph({
      ["17999"]: (_url, init) =>
        init?.method === "DELETE" ? { success: true } : { error: { message: "Object does not exist", code: 100 } },
    });
    const result = await runAction(
      registry,
      "instagram_media_delete",
      { media_id: "17999", confirm: true },
      ctxFor("editor", fetchFn, writable),
    );
    expect(result).toEqual({ ok: true, data: { media_id: "17999", deleted: true } });
    expect(fetchFn.mock.calls.some((c) => (c[1] as RequestInit | undefined)?.method === "DELETE")).toBe(true);
  });

  it("reports deleted=false when the media is still readable after delete", async () => {
    const fetchFn = fakeGraph({
      ["17998"]: (_url, init) => (init?.method === "DELETE" ? { success: true } : { id: "17998" }),
    });
    const result = await runAction(
      registry,
      "instagram_media_delete",
      { media_id: "17998", confirm: true },
      ctxFor("editor", fetchFn, writable),
    );
    expect(result).toEqual({ ok: true, data: { media_id: "17998", deleted: false } });
  });

  it("a viewer cannot delete media", async () => {
    const fetchFn = fakeGraph({});
    const result = await runAction(registry, "instagram_media_delete", { media_id: "17999", confirm: true }, ctxFor("viewer", fetchFn, writable));
    expect(result).toMatchObject({ ok: false });
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("Instagram carousel (M2 #13)", () => {
  it("creates child containers, a CAROUSEL parent with the caption, then publishes the parent", async () => {
    let child = 0;
    const fetchFn = fakeGraph({
      [`${IG}/media`]: (_url, init) => {
        const body = new URLSearchParams(String(init?.body));
        return body.get("media_type") === "CAROUSEL" ? { id: "parent" } : { id: `child-${++child}` };
      },
      [`${IG}/media_publish`]: () => ({ id: "carousel-media" }),
    });
    const result = await runAction(
      registry,
      "instagram_carousel_publish",
      { image_urls: ["https://example.com/1.jpg", "https://example.com/2.jpg"], caption: "兩張", confirm: true },
      ctxFor("editor", fetchFn, writable),
    );
    expect(result).toEqual({ ok: true, data: { container_id: "parent", child_ids: ["child-1", "child-2"], media_id: "carousel-media" } });
    const bodies = fetchFn.mock.calls
      .filter((c) => (c[1] as RequestInit | undefined)?.method === "POST")
      .map((c) => [String(c[0]).split("/").pop(), new URLSearchParams(String((c[1] as RequestInit).body))] as const);
    expect(bodies[0]![1].get("is_carousel_item")).toBe("true");
    expect(bodies[0]![1].has("caption")).toBe(false);
    const parent = bodies.find(([, b]) => b.get("media_type") === "CAROUSEL")![1];
    expect(parent.get("children")).toBe("child-1,child-2");
    expect(parent.get("caption")).toBe("兩張");
    expect(bodies.at(-1)![1].get("creation_id")).toBe("parent");
  });

  it("needs 2 to 10 images", async () => {
    const fetchFn = fakeGraph({});
    for (const n of [1, 11]) {
      const urls = Array.from({ length: n }, (_, i) => `https://example.com/${i}.jpg`);
      const result = await runAction(registry, "instagram_carousel_publish", { image_urls: urls, confirm: true }, ctxFor("editor", fetchFn, writable));
      expect(result).toMatchObject({ ok: false, code: "invalid_input" });
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("Instagram video publish waits for processing (M2 #13)", () => {
  // 影片 container 要等 Meta 轉檔；未 FINISHED 就 media_publish 會被拒絕。
  it("polls the container status_code until FINISHED before publishing a reel", async () => {
    const statuses = ["IN_PROGRESS", "IN_PROGRESS", "FINISHED"];
    const fetchFn = fakeGraph({
      [`${IG}/media`]: () => ({ id: "reel-container" }),
      ["reel-container"]: () => ({ id: "reel-container", status_code: statuses.shift() }),
      [`${IG}/media_publish`]: () => ({ id: "reel-media" }),
    });
    const result = await runAction(
      registry,
      "instagram_publish",
      { video_url: "https://example.com/r.mp4", caption: "測", confirm: true },
      ctxFor("editor", fetchFn, writable),
    );
    expect(result).toEqual({ ok: true, data: { container_id: "reel-container", media_id: "reel-media" } });
    const paths = fetchFn.mock.calls.map((c) => new URL(String(c[0])).pathname.split("/").pop());
    expect(paths.filter((p) => p === "reel-container")).toHaveLength(3);
    expect(paths.at(-1)).toBe("media_publish");
  });

  it("fails without publishing when processing reports ERROR", async () => {
    const fetchFn = fakeGraph({
      [`${IG}/media`]: () => ({ id: "bad-container" }),
      ["bad-container"]: () => ({ id: "bad-container", status_code: "ERROR", status: "Error: unsupported codec" }),
      [`${IG}/media_publish`]: () => ({ id: "never" }),
    });
    const result = await runAction(
      registry,
      "instagram_publish",
      { video_url: "https://example.com/bad.mp4", confirm: true },
      ctxFor("editor", fetchFn, writable),
    );
    expect(result).toMatchObject({ ok: false });
    expect(JSON.stringify(result)).toContain("unsupported codec");
    expect(fetchFn.mock.calls.some((c) => String(c[0]).endsWith("media_publish"))).toBe(false);
  });
});

describe("Instagram image publish retries when media is not ready (M2 #13)", () => {
  // 真實路徑踩到：圖片 container 偶爾還沒處理完，media_publish 回 9007「Media ID is not available」。
  it("waits for FINISHED and publishes once more after a 9007", async () => {
    let publishCalls = 0;
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input)).pathname.replace(/^\/v[\d.]+\//, "");
      if (path === `${IG}/media`) return Response.json({ id: "img-container" });
      if (path === "img-container") return Response.json({ id: "img-container", status_code: "FINISHED" });
      if (path === `${IG}/media_publish` && init?.method === "POST") {
        publishCalls++;
        if (publishCalls === 1) {
          return Response.json({ error: { message: "Media ID is not available", code: 9007, error_subcode: 2207027 } }, { status: 400 });
        }
        return Response.json({ id: "img-media" });
      }
      return Response.json({ error: { message: `no route ${path}`, code: 803 } }, { status: 404 });
    });
    const result = await runAction(
      registry,
      "instagram_publish",
      { image_url: "https://example.com/a.jpg", confirm: true },
      ctxFor("editor", fetchFn as unknown as typeof fetch, writable),
    );
    expect(result).toEqual({ ok: true, data: { container_id: "img-container", media_id: "img-media" } });
    expect(publishCalls).toBe(2);
  });

  it("does not retry other publish errors", async () => {
    let publishCalls = 0;
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname.replace(/^\/v[\d.]+\//, "");
      if (path === `${IG}/media`) return Response.json({ id: "img-container" });
      if (path === `${IG}/media_publish`) {
        publishCalls++;
        return Response.json({ error: { message: "Permissions error", code: 10 } }, { status: 403 });
      }
      return Response.json({ error: { message: `no route ${path}`, code: 803 } }, { status: 404 });
    });
    const result = await runAction(
      registry,
      "instagram_publish",
      { image_url: "https://example.com/a.jpg", confirm: true },
      ctxFor("editor", fetchFn as unknown as typeof fetch, writable),
    );
    expect(result).toMatchObject({ ok: false });
    expect(publishCalls).toBe(1);
  });
});

describe("Facebook scheduled and photo posts (M2 #13)", () => {
  // fixedNow = 2026-12-13T04:00:00Z
  const bodyOf = (call: unknown[]) => new URLSearchParams(String((call[1] as RequestInit).body));
  const posts = (f: ReturnType<typeof fakeGraph>) => f.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === "POST");

  it("schedules a post: unpublished with scheduled_publish_time, read back", async () => {
    const fetchFn = fakeGraph({
      [`${PAGE}/feed`]: () => ({ id: `${PAGE}_9` }),
      [`${PAGE}_9`]: () => ({ id: `${PAGE}_9`, is_published: false, scheduled_publish_time: Date.parse("2026-12-20T12:00:00Z") / 1000 }),
    });
    const result = await runAction(
      registry,
      "facebook_page_post",
      { message: "週末見", scheduled_at: "2026-12-20T20:00:00+08:00", confirm: true },
      ctxFor("editor", fetchFn, writable),
    );
    const epoch = String(Date.parse("2026-12-20T20:00:00+08:00") / 1000);
    expect(bodyOf(posts(fetchFn)[0]!).get("published")).toBe("false");
    expect(bodyOf(posts(fetchFn)[0]!).get("scheduled_publish_time")).toBe(epoch);
    expect(result).toMatchObject({ ok: true, data: { id: `${PAGE}_9`, is_published: false, scheduled_publish_time: "2026-12-20T12:00:00.000Z" } });
  });

  it("refuses a schedule under 10 minutes or over 30 days ahead, or with published=true, before calling Meta", async () => {
    const fetchFn = fakeGraph({});
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ message: "x", scheduled_at: "2026-12-13T04:05:00Z", confirm: true }, "error"],
      [{ message: "x", scheduled_at: "2027-01-20T00:00:00Z", confirm: true }, "error"],
      [{ message: "x", scheduled_at: "2026-12-14T00:00:00Z", published: true, confirm: true }, "invalid_input"],
      [{ message: "x", scheduled_at: "2026-12-14T00:00:00", confirm: true }, "invalid_input"],
    ];
    for (const [input, code] of cases) {
      const result = await runAction(registry, "facebook_page_post", input, ctxFor("editor", fetchFn, writable));
      expect(result).toMatchObject({ ok: false, code });
      if (code === "error") expect(JSON.stringify(result)).toContain("10 minutes");
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("publishes a photo now via /photos with the caption and reads back the post", async () => {
    const fetchFn = fakeGraph({
      [`${PAGE}/photos`]: () => ({ id: "photo1", post_id: `${PAGE}_7` }),
      [`${PAGE}_7`]: () => ({ id: `${PAGE}_7`, is_published: true, permalink_url: "https://facebook.com/p/7" }),
    });
    const result = await runAction(
      registry,
      "facebook_page_post",
      { message: "新酒單", image_url: "https://example.com/menu.jpg", confirm: true },
      ctxFor("editor", fetchFn, writable),
    );
    const body = bodyOf(posts(fetchFn)[0]!);
    expect(body.get("url")).toBe("https://example.com/menu.jpg");
    expect(body.get("caption")).toBe("新酒單");
    expect(body.has("published")).toBe(false);
    expect(result).toEqual({ ok: true, data: { id: `${PAGE}_7`, photo_id: "photo1", is_published: true, permalink_url: "https://facebook.com/p/7" } });
  });

  // 真實路徑踩到：/photos 帶 published=false 只會上傳一張未發佈照片、沒有 post_id，不是管理者能審的未發佈貼文。
  it("unpublished or scheduled photo: uploads the photo unpublished, then creates the feed post with attached_media", async () => {
    const fetchFn = fakeGraph({
      [`${PAGE}/photos`]: () => ({ id: "photo2" }),
      [`${PAGE}/feed`]: () => ({ id: `${PAGE}_8` }),
      [`${PAGE}_8`]: () => ({ id: `${PAGE}_8`, is_published: false, scheduled_publish_time: Date.parse("2026-12-20T12:00:00Z") / 1000 }),
    });
    const result = await runAction(
      registry,
      "facebook_page_post",
      { message: "新酒單", image_url: "https://example.com/menu.jpg", scheduled_at: "2026-12-20T20:00:00+08:00", confirm: true },
      ctxFor("editor", fetchFn, writable),
    );
    const [photo, feed] = posts(fetchFn).map(bodyOf);
    expect(photo!.get("url")).toBe("https://example.com/menu.jpg");
    expect(photo!.get("published")).toBe("false");
    expect(photo!.get("temporary")).toBe("true");
    expect(photo!.has("caption")).toBe(false);
    expect(feed!.get("message")).toBe("新酒單");
    expect(JSON.parse(feed!.get("attached_media[0]")!)).toEqual({ media_fbid: "photo2" });
    expect(feed!.get("published")).toBe("false");
    expect(feed!.get("scheduled_publish_time")).toBe(String(Date.parse("2026-12-20T12:00:00Z") / 1000));
    expect(result).toEqual({
      ok: true,
      data: { id: `${PAGE}_8`, photo_id: "photo2", is_published: false, scheduled_publish_time: "2026-12-20T12:00:00.000Z" },
    });
  });

  it("rejects link together with image_url", async () => {
    const fetchFn = fakeGraph({});
    const result = await runAction(
      registry,
      "facebook_page_post",
      { message: "x", link: "https://example.com", image_url: "https://example.com/a.jpg", confirm: true },
      ctxFor("editor", fetchFn, writable),
    );
    expect(result).toMatchObject({ ok: false, code: "invalid_input" });
  });
});
