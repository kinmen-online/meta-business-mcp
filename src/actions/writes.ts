import { z } from "zod";
import { defineAction, type Ctx } from "../kit";
import { configured, graphId } from "./common";
import { MetaGraphError } from "../graph";

// M1 不開寫入；這些 action 保留原本行為，ALLOW_WRITES 與 confirm=true 由 runAction／schema 把關。
const confirm = z.literal(true).describe("Must be true after the exact content is approved by a human");
const idOut = z.object({ id: z.string() }).strict();

// Meta 規定排程時間要在 10 分鐘到 30 天之後；先在這裡擋，避免送出才被拒。
const SCHEDULE_MIN_MS = 10 * 60 * 1000;
const SCHEDULE_MAX_MS = 30 * 24 * 60 * 60 * 1000;

export const facebookPagePost = defineAction({
  name: "facebook_page_post",
  title: "Publish Facebook Page post",
  description:
    "Publish a Facebook Page post, optionally with one photo (image_url, public HTTPS) or scheduled (scheduled_at, ISO time with timezone, 10 minutes to 30 days ahead; scheduled posts stay unpublished until then). published=false creates an unpublished post that only Page admins can see. Requires ALLOW_WRITES=true and confirm=true after exact text approval. Reads the post back after creating it.",
  kind: "write",
  input: z
    .object({
      message: z.string().min(1).max(63206),
      link: z.url().optional(),
      image_url: z.url().optional().describe("Public HTTPS image URL; posts a photo with message as caption"),
      published: z.boolean().optional().describe("false = unpublished post visible only to Page admins; default true"),
      scheduled_at: z.iso.datetime({ offset: true }).optional().describe("When to publish, with timezone, e.g. 2026-12-20T20:00:00+08:00"),
      confirm,
    })
    .strict()
    .refine((v) => !(v.link && v.image_url), { message: "Use either link or image_url, not both" })
    .refine((v) => !(v.scheduled_at && v.published === true), { message: "A scheduled post cannot also be published now" }),
  output: z
    .object({
      id: z.string(),
      photo_id: z.string().optional(),
      is_published: z.boolean().nullable(),
      scheduled_publish_time: z.string().optional(),
      permalink_url: z.string().optional(),
    })
    .strict(),
  run: async (input, ctx) => {
    const id = configured(ctx, "FACEBOOK_PAGE_ID");
    let scheduled: string | undefined;
    if (input.scheduled_at) {
      const at = Date.parse(input.scheduled_at);
      const ahead = at - ctx.now().getTime();
      if (ahead < SCHEDULE_MIN_MS || ahead > SCHEDULE_MAX_MS) {
        throw new Error("scheduled_at must be between 10 minutes and 30 days from now");
      }
      scheduled = String(Math.floor(at / 1000));
    }
    const token = await ctx.graph.pageToken(id);
    const unpublished = input.published === false || scheduled !== undefined;
    let postId: string;
    let photoId: string | undefined;
    if (input.image_url && unpublished) {
      // /photos 帶 published=false 只會得到一張未發佈照片、沒有貼文；要先上傳，再用 attached_media 建未發佈／排程貼文。
      const photo = await ctx.graph.post<{ id: string }>(`${id}/photos`, { url: input.image_url, published: "false", temporary: "true" }, token);
      photoId = photo.id;
      const created = await ctx.graph.post<{ id: string }>(
        `${id}/feed`,
        { message: input.message, "attached_media[0]": JSON.stringify({ media_fbid: photo.id }), published: "false", scheduled_publish_time: scheduled },
        token,
      );
      postId = created.id;
    } else if (input.image_url) {
      const photo = await ctx.graph.post<{ id: string; post_id?: string }>(`${id}/photos`, { url: input.image_url, caption: input.message }, token);
      photoId = photo.id;
      postId = photo.post_id ?? photo.id;
    } else {
      const created = await ctx.graph.post<{ id: string }>(
        `${id}/feed`,
        { message: input.message, link: input.link, published: unpublished ? "false" : undefined, scheduled_publish_time: scheduled },
        token,
      );
      postId = created.id;
    }
    // 讀回失敗不能讓已建立的貼文被回報成失敗：呼叫端會重試而重複發文。
    const back = await ctx.graph
      .get<{ is_published?: boolean; permalink_url?: string; scheduled_publish_time?: number }>(
        postId,
        { fields: "id,is_published,permalink_url,scheduled_publish_time" },
        token,
      )
      .catch(() => ({}) as { is_published?: boolean; permalink_url?: string; scheduled_publish_time?: number });
    return {
      id: postId,
      ...(photoId ? { photo_id: photoId } : {}),
      is_published: typeof back.is_published === "boolean" ? back.is_published : null,
      ...(typeof back.scheduled_publish_time === "number" ? { scheduled_publish_time: new Date(back.scheduled_publish_time * 1000).toISOString() } : {}),
      ...(back.permalink_url ? { permalink_url: back.permalink_url } : {}),
    };
  },
});

// 影片 container 要等 Meta 轉檔完才能 media_publish，否則會被拒；最多等約 5 分鐘。
const CONTAINER_POLL_MS = 5_000;
const CONTAINER_POLL_TRIES = 60;

async function waitForContainer(ctx: Ctx, containerId: string): Promise<void> {
  const sleep = ctx.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let i = 0; i < CONTAINER_POLL_TRIES; i++) {
    const c = await ctx.graph.get<{ status_code?: string; status?: string }>(containerId, { fields: "status_code,status" });
    if (c.status_code === "FINISHED") return;
    if (c.status_code === "ERROR" || c.status_code === "EXPIRED") {
      throw new Error(`Instagram media processing failed: ${c.status_code}${c.status ? ` (${c.status})` : ""}`);
    }
    await sleep(CONTAINER_POLL_MS);
  }
  throw new Error("Instagram media is still processing; not published. Try again later with a new request.");
}

export const instagramPublish = defineAction({
  name: "instagram_publish",
  title: "Publish Instagram media",
  description:
    "Publish one Instagram image or reel, or a story (as_story=true), from a public URL. Stories take no caption. Requires ALLOW_WRITES=true and confirm=true after exact media/caption approval.",
  kind: "write",
  input: z
    .object({
      image_url: z.url().optional(),
      video_url: z.url().optional(),
      caption: z.string().max(2200).optional(),
      as_story: z.boolean().optional().describe("true = publish as a story (visible 24h); stories take no caption"),
      confirm,
    })
    .strict()
    .refine((v) => Boolean(v.image_url) !== Boolean(v.video_url), { message: "Provide exactly one of image_url or video_url" })
    // 限動不吃 caption；收下卻被 Graph 默默丟掉，會讓人以為文字有發出去。
    .refine((v) => !(v.as_story && v.caption), { message: "Stories do not support a caption", path: ["caption"] }),
  output: z.object({ container_id: z.string(), media_id: z.string() }).strict(),
  run: async (input, ctx) => {
    const id = configured(ctx, "INSTAGRAM_USER_ID");
    const container = await ctx.graph.post<{ id?: string }>(`${id}/media`, {
      image_url: input.image_url,
      video_url: input.video_url,
      media_type: input.as_story ? "STORIES" : input.video_url ? "REELS" : undefined,
      caption: input.caption,
    });
    if (!container.id) throw new Error("Instagram media container did not return an id");
    if (input.video_url) await waitForContainer(ctx, container.id);
    const publish = () => ctx.graph.post<{ id: string }>(`${id}/media_publish`, { creation_id: container.id });
    // 圖片 container 偶爾也還沒處理完（9007），等它 FINISHED 再發一次；其他錯誤照常拋出。
    const published = await publish().catch(async (err: unknown) => {
      if (!(err instanceof MetaGraphError) || err.meta.code !== 9007) throw err;
      await waitForContainer(ctx, container.id!);
      return publish();
    });
    return { container_id: container.id, media_id: published.id };
  },
});

// 回覆已建立就不回報失敗（呼叫端會重試而重複回覆）；讀回失敗只標 verified=false。
const replyOut = z.object({ id: z.string(), verified: z.boolean() }).strict();
const replyInput = z.object({ comment_id: graphId, message: z.string().min(1).max(8000), confirm }).strict();

export const facebookCommentReply = defineAction({
  name: "facebook_comment_reply",
  title: "Reply to Facebook comment",
  description: "Reply to a Facebook comment as the Page, then read the reply back (verified=false if the readback fails; the reply may still exist). Requires ALLOW_WRITES=true and confirm=true.",
  kind: "write",
  input: replyInput,
  output: replyOut,
  run: async (input, ctx) => {
    const token = await ctx.graph.pageToken(configured(ctx, "FACEBOOK_PAGE_ID"));
    const created = await ctx.graph.post<{ id: string }>(`${input.comment_id}/comments`, { message: input.message }, token);
    const verified = await ctx.graph.get(created.id, { fields: "id" }, token).then(() => true, () => false);
    return { id: created.id, verified };
  },
});

export const instagramCommentReply = defineAction({
  name: "instagram_comment_reply",
  title: "Reply to Instagram comment",
  description: "Reply to an Instagram comment, then read the reply back (verified=false if the readback fails; the reply may still exist). Requires ALLOW_WRITES=true and confirm=true.",
  kind: "write",
  input: replyInput,
  output: replyOut,
  run: async (input, ctx) => {
    const created = await ctx.graph.post<{ id: string }>(`${input.comment_id}/replies`, { message: input.message });
    const verified = await ctx.graph.get(created.id, { fields: "id" }).then(() => true, () => false);
    return { id: created.id, verified };
  },
});

export const instagramMediaDelete = defineAction({
  name: "instagram_media_delete",
  title: "Delete Instagram media",
  description:
    "Delete one Instagram post, reel or story by media id, then read it back to confirm it is gone. Requires ALLOW_WRITES=true and confirm=true after the exact media id is approved.",
  kind: "write",
  input: z.object({ media_id: graphId, confirm }).strict(),
  output: z.object({ media_id: z.string(), deleted: z.boolean() }).strict(),
  run: async (input, ctx) => {
    await ctx.graph.delete(input.media_id);
    // DELETE 回 success 不等於真的消失；讀得回來就照實回報 deleted=false。
    const stillThere = await ctx.graph.get(input.media_id, { fields: "id" }).then(
      () => true,
      () => false,
    );
    return { media_id: input.media_id, deleted: !stillThere };
  },
});

export const instagramCarouselPublish = defineAction({
  name: "instagram_carousel_publish",
  title: "Publish Instagram carousel",
  description:
    "Publish one Instagram carousel of 2 to 10 images from public URLs, with an optional caption. Requires ALLOW_WRITES=true and confirm=true after exact media/caption approval.",
  kind: "write",
  input: z
    .object({ image_urls: z.array(z.url()).min(2).max(10), caption: z.string().max(2200).optional(), confirm })
    .strict(),
  output: z.object({ container_id: z.string(), child_ids: z.array(z.string()), media_id: z.string() }).strict(),
  run: async (input, ctx) => {
    const id = configured(ctx, "INSTAGRAM_USER_ID");
    const childIds: string[] = [];
    // 子項逐一建立：Graph 對同帳號並行建 container 容易回 rate limit，順序也要和輸入一致。
    for (const url of input.image_urls) {
      const child = await ctx.graph.post<{ id?: string }>(`${id}/media`, { image_url: url, is_carousel_item: "true" });
      if (!child.id) throw new Error("Instagram carousel item container did not return an id");
      childIds.push(child.id);
    }
    const parent = await ctx.graph.post<{ id?: string }>(`${id}/media`, {
      media_type: "CAROUSEL",
      children: childIds.join(","),
      caption: input.caption,
    });
    if (!parent.id) throw new Error("Instagram carousel container did not return an id");
    const published = await ctx.graph.post<{ id: string }>(`${id}/media_publish`, { creation_id: parent.id });
    return { container_id: parent.id, child_ids: childIds, media_id: published.id };
  },
});
