import { z } from "zod";
import { defineAction } from "../kit";
import { configured, cursorOf, graphId, nextCursor, type GraphList } from "./common";

const confirm = z.literal(true).describe("Must be true after a human approves this exact change");
const listShape = {
  limit: z.number().int().min(1).max(100).optional(),
  after: z.string().optional().describe("Cursor from the previous page"),
};

export const facebookCommentsList = defineAction({
  name: "facebook_comments_list",
  title: "List Facebook post comments",
  description: "List comments on one Facebook Page post (Graph order), with is_hidden for each returned comment.",
  kind: "read",
  input: z.object({ post_id: graphId, ...listShape }).strict(),
  output: z
    .object({
      items: z.array(
        z
          .object({
            id: z.string(),
            message: z.string().optional(),
            created_time: z.string().optional(),
            from_name: z.string().optional(),
            is_hidden: z.boolean().optional(),
            reply_count: z.number().optional(),
          })
          .strict(),
      ),
      next_cursor: nextCursor,
    })
    .strict(),
  run: async (input, ctx) => {
    const token = await ctx.graph.pageToken(configured(ctx, "FACEBOOK_PAGE_ID"));
    const raw = await ctx.graph.get<GraphList>(
      `${input.post_id}/comments`,
      { fields: "id,message,created_time,from{name},is_hidden,comment_count", limit: input.limit ?? 25, after: input.after },
      token,
    );
    const items = (raw.data ?? []).map((c) => {
      const r = c as { id: string; message?: string; created_time?: string; from?: { name?: string }; is_hidden?: boolean; comment_count?: number };
      return {
        id: r.id,
        ...(r.message !== undefined ? { message: r.message } : {}),
        ...(r.created_time ? { created_time: r.created_time } : {}),
        ...(r.from?.name ? { from_name: r.from.name } : {}),
        ...(typeof r.is_hidden === "boolean" ? { is_hidden: r.is_hidden } : {}),
        ...(typeof r.comment_count === "number" ? { reply_count: r.comment_count } : {}),
      };
    });
    return { items, next_cursor: cursorOf(raw) };
  },
});

export const instagramCommentsList = defineAction({
  name: "instagram_comments_list",
  title: "List Instagram media comments",
  description: "List comments on one Instagram media. Hidden comments are not returned by Meta, so a hidden comment disappears from this list until it is unhidden.",
  kind: "read",
  input: z.object({ media_id: graphId, ...listShape }).strict(),
  output: z
    .object({
      items: z.array(
        z
          .object({
            id: z.string(),
            text: z.string().optional(),
            timestamp: z.string().optional(),
            username: z.string().optional(),
            hidden: z.boolean().optional(),
            like_count: z.number().optional(),
          })
          .strict(),
      ),
      next_cursor: nextCursor,
    })
    .strict(),
  run: async (input, ctx) => {
    const raw = await ctx.graph.get<GraphList>(`${input.media_id}/comments`, {
      fields: "id,text,timestamp,username,hidden,like_count",
      limit: input.limit ?? 25,
      after: input.after,
    });
    const items = (raw.data ?? []).map((c) => {
      const r = c as { id: string; text?: string; timestamp?: string; username?: string; hidden?: boolean; like_count?: number };
      return {
        id: r.id,
        ...(r.text !== undefined ? { text: r.text } : {}),
        ...(r.timestamp ? { timestamp: r.timestamp } : {}),
        ...(r.username ? { username: r.username } : {}),
        ...(typeof r.hidden === "boolean" ? { hidden: r.hidden } : {}),
        ...(typeof r.like_count === "number" ? { like_count: r.like_count } : {}),
      };
    });
    return { items, next_cursor: cursorOf(raw) };
  },
});

const hideInput = z.object({ comment_id: graphId, hidden: z.boolean().describe("true = hide, false = unhide"), confirm }).strict();
const hideOutput = z.object({ comment_id: z.string(), hidden: z.boolean().nullable() }).strict();

export const facebookCommentHide = defineAction({
  name: "facebook_comment_hide",
  title: "Hide or unhide Facebook comment",
  description:
    "Hide (hidden=true) or unhide a comment on the Page's post, then read it back and report the actual state. Requires ALLOW_WRITES=true and confirm=true.",
  kind: "write",
  input: hideInput,
  output: hideOutput,
  run: async (input, ctx) => {
    const token = await ctx.graph.pageToken(configured(ctx, "FACEBOOK_PAGE_ID"));
    await ctx.graph.post(input.comment_id, { is_hidden: String(input.hidden) }, token);
    // 回報讀回的實際狀態，不是照抄要求的值。
    const back = await ctx.graph
      .get<{ is_hidden?: boolean }>(input.comment_id, { fields: "id,is_hidden" }, token)
      .catch(() => ({}) as { is_hidden?: boolean });
    return { comment_id: input.comment_id, hidden: typeof back.is_hidden === "boolean" ? back.is_hidden : null };
  },
});

export const instagramCommentHide = defineAction({
  name: "instagram_comment_hide",
  title: "Hide or unhide Instagram comment",
  description:
    "Hide (hidden=true) or unhide a comment on the account's media, then read it back and report the actual state. Requires ALLOW_WRITES=true and confirm=true.",
  kind: "write",
  input: hideInput,
  output: hideOutput,
  run: async (input, ctx) => {
    await ctx.graph.post(input.comment_id, { hide: String(input.hidden) });
    const back = await ctx.graph
      .get<{ hidden?: boolean }>(input.comment_id, { fields: "id,hidden" })
      .catch(() => ({}) as { hidden?: boolean });
    return { comment_id: input.comment_id, hidden: typeof back.hidden === "boolean" ? back.hidden : null };
  },
});
