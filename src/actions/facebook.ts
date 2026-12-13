import { z } from "zod";
import { defineAction, pick, type Ctx } from "../kit";
import { reportTimezone } from "../time";
import { configured, cursorOf, empty, inclusiveDays, isoDate, listInput, metricName, nextCursor, windowQuery, windowQueryShape, type GraphInsight, type GraphList } from "./common";

export const fbPage = z
  .object({
    id: z.string(),
    name: z.string().optional(),
    username: z.string().optional(),
    about: z.string().optional(),
    category: z.string().optional(),
    fan_count: z.number().int().optional(),
    followers_count: z.number().int().optional(),
    link: z.string().optional(),
    website: z.string().optional(),
    phone: z.string().optional(),
  })
  .strict();

export async function readFacebookPage(ctx: Ctx) {
  const id = configured(ctx, "FACEBOOK_PAGE_ID");
  const token = await ctx.graph.pageToken(id);
  return pick(fbPage, await ctx.graph.get(id, { fields: Object.keys(fbPage.shape).join(",") }, token)) as z.input<typeof fbPage>;
}

export const facebookPageProfile = defineAction({
  name: "facebook_page_profile",
  title: "Facebook Page profile",
  description: "Read the configured Facebook Page basics, followers_count and fan_count.",
  kind: "read",
  input: empty,
  output: fbPage,
  run: async (_input, ctx) => readFacebookPage(ctx),
});

// page_impressions_unique 等 impressions 系列已被 Meta 停用（lead review #2），改用 media view 系列。
const PAGE_DEFAULT_METRICS = ["page_media_view", "page_total_media_view_unique", "page_post_engagements", "page_views_total"];
// Page insights 的 since..until 最多 90 天（lead review #2）。
const PAGE_MAX_DAYS = 90;
const pageInsightValue = z.union([z.number(), z.record(z.string(), z.number())]).nullable();

export const facebookPageInsights = defineAction({
  name: "facebook_page_insights",
  title: "Facebook Page insights",
  description:
    "Read Facebook Page insights for a period. Optional since/until are whole days inclusive in REPORT_TIMEZONE; the result records the exact query.",
  kind: "read",
  input: z
    .object({
      period: z.enum(["day", "week", "days_28", "month", "lifetime"]).default("days_28"),
      since: isoDate.optional(),
      until: isoDate.optional(),
      metrics: z.array(metricName).min(1).max(20).optional(),
    })
    .strict()
    .refine((v) => (v.since === undefined) === (v.until === undefined), { message: "Give both since and until, or neither", path: ["until"] })
    .refine((v) => !v.since || !v.until || v.since <= v.until, { message: "until must not be before since", path: ["until"] })
    .refine((v) => !v.since || !v.until || inclusiveDays(v.since, v.until) <= PAGE_MAX_DAYS, {
      message: `Page insights cover at most ${PAGE_MAX_DAYS} days per request`,
      path: ["until"],
    }),
  output: z
    .object({
      query: z
        .object({
          metrics: z.array(metricName),
          period: z.string(),
          timezone: z.string(),
          since: windowQueryShape.since.optional(),
          until: windowQueryShape.until.optional(),
          since_epoch: windowQueryShape.since_epoch.optional(),
          until_epoch: windowQueryShape.until_epoch.optional(),
        })
        .strict(),
      retrieved_at: z.string(),
      metrics: z.array(
        z
          .object({
            name: z.string(),
            period: z.string(),
            values: z.array(z.object({ value: pageInsightValue, end_time: z.string().optional() }).strict()),
          })
          .strict(),
      ),
    })
    .strict(),
  run: async (input, ctx) => {
    const id = configured(ctx, "FACEBOOK_PAGE_ID");
    const metrics = input.metrics ?? PAGE_DEFAULT_METRICS;
    const window = input.since && input.until ? windowQuery(input.since, input.until, ctx) : undefined;
    const token = await ctx.graph.pageToken(id);
    const raw = await ctx.graph.get<{ data?: GraphInsight[] }>(
      `${id}/insights`,
      { metric: metrics.join(","), period: input.period, since: window?.since_epoch, until: window?.until_epoch },
      token,
    );
    return {
      query: window
        ? { metrics, period: input.period, ...window }
        : { metrics, period: input.period, timezone: reportTimezone(ctx.env.REPORT_TIMEZONE) },
      retrieved_at: ctx.now().toISOString(),
      metrics: (raw.data ?? []).map((m) => ({
        name: String(m.name),
        period: String(m.period),
        values: (m.values ?? []).map((v) => {
          const value = v.value === undefined ? null : (v.value as z.input<typeof pageInsightValue>);
          return v.end_time ? { value, end_time: v.end_time } : { value };
        }),
      })),
    };
  },
});

const fbPost = z
  .object({
    id: z.string(),
    message: z.string().optional(),
    created_time: z.string().optional(),
    permalink_url: z.string().optional(),
    shares_count: z.number().int().optional(),
    reactions_count: z.number().int().optional(),
    comments_count: z.number().int().optional(),
  })
  .strict();

type RawPost = {
  shares?: { count?: number };
  reactions?: { summary?: { total_count?: number } };
  comments?: { summary?: { total_count?: number } };
};

export const facebookPagePosts = defineAction({
  name: "facebook_page_posts",
  title: "Facebook Page posts",
  description: "List recent Facebook Page posts with share, reaction, and comment counts. Pass next_cursor as after for the next page.",
  kind: "read",
  input: listInput,
  output: z.object({ items: z.array(fbPost), next_cursor: nextCursor }).strict(),
  run: async (input, ctx) => {
    const id = configured(ctx, "FACEBOOK_PAGE_ID");
    const token = await ctx.graph.pageToken(id);
    const raw = await ctx.graph.get<GraphList>(
      `${id}/posts`,
      {
        fields: "id,message,created_time,permalink_url,shares,reactions.summary(true).limit(0),comments.summary(true).limit(0)",
        limit: input.limit,
        after: input.after,
      },
      token,
    );
    return {
      items: (raw.data ?? []).map((p) => {
        const post = p as RawPost;
        return pick(fbPost, {
          ...(p as Record<string, unknown>),
          shares_count: post.shares?.count,
          reactions_count: post.reactions?.summary?.total_count,
          comments_count: post.comments?.summary?.total_count,
        }) as z.input<typeof fbPost>;
      }),
      next_cursor: cursorOf(raw),
    };
  },
});
