import { z } from "zod";
import { defineAction, pick, type Ctx } from "../kit";
import {
  configured,
  cursorOf,
  empty,
  graphId,
  inclusiveDays,
  isoDate,
  listInput,
  metricName,
  nextCursor,
  windowQuery,
  windowQueryShape,
  type GraphInsight,
  type GraphList,
} from "./common";

export const igProfile = z
  .object({
    id: z.string(),
    username: z.string().optional(),
    name: z.string().optional(),
    biography: z.string().optional(),
    website: z.string().optional(),
    followers_count: z.number().int().optional(),
    follows_count: z.number().int().optional(),
    media_count: z.number().int().optional(),
    profile_picture_url: z.string().optional(),
  })
  .strict();

const IG_PROFILE_FIELDS = Object.keys(igProfile.shape).join(",");

export async function readInstagramProfile(ctx: Ctx) {
  const id = configured(ctx, "INSTAGRAM_USER_ID");
  return pick(igProfile, await ctx.graph.get(id, { fields: IG_PROFILE_FIELDS })) as z.input<typeof igProfile>;
}

export const instagramProfile = defineAction({
  name: "instagram_profile",
  title: "Instagram profile",
  description: "Read the configured Instagram professional account profile and counts.",
  kind: "read",
  input: empty,
  output: igProfile,
  run: async (_input, ctx) => readInstagramProfile(ctx),
});

// profile_views、website_clicks 已被 Meta 淘汰（lead review #2）。
// 不帶 breakdown 只回空值；follow_type 的 FOLLOWER／NON_FOLLOWER 才是追蹤／取消追蹤（對官方 connector 驗過）。
const FOLLOWS_METRIC = "follows_and_unfollows";
const IG_ACCOUNT_DEFAULT_METRICS = ["views", "reach", "accounts_engaged", "total_interactions", "follows_and_unfollows", "profile_links_taps"];
// IG account insights 的 since..until 最多 30 天，超過 Graph 會回錯；先在輸入層擋，錯誤訊息比較好懂。
const IG_MAX_DAYS = 30;

export const instagramAccountInsights = defineAction({
  name: "instagram_account_insights",
  title: "Instagram account insights",
  description:
    "Read Instagram account insights (metric_type=total_value) for whole days since..until inclusive, in REPORT_TIMEZONE. The result records the exact query for parity comparison.",
  kind: "read",
  input: z
    .object({
      since: isoDate.describe("First day, YYYY-MM-DD, inclusive"),
      until: isoDate.describe("Last day, YYYY-MM-DD, inclusive"),
      metrics: z.array(metricName).min(1).max(20).optional(),
    })
    .strict()
    .refine((v) => v.since <= v.until, { message: "until must not be before since", path: ["until"] })
    .refine((v) => inclusiveDays(v.since, v.until) <= IG_MAX_DAYS, {
      message: `Instagram account insights cover at most ${IG_MAX_DAYS} days per request`,
      path: ["until"],
    }),
  output: z
    .object({
      query: z
        .object({
          metrics: z.array(metricName),
          period: z.literal("day"),
          metric_type: z.literal("total_value"),
          ...windowQueryShape,
        })
        .strict(),
      retrieved_at: z.string(),
      metrics: z.array(
        z
          .object({
            name: z.string(),
            period: z.string(),
            value: z.number().nullable(),
            breakdown: z.object({ follows: z.number(), unfollows: z.number() }).strict().optional(),
          })
          .strict(),
      ),
    })
    .strict(),
  run: async (input, ctx) => {
    const id = configured(ctx, "INSTAGRAM_USER_ID");
    const metrics = input.metrics ?? IG_ACCOUNT_DEFAULT_METRICS;
    const window = windowQuery(input.since, input.until, ctx);
    const base = { period: "day", metric_type: "total_value", since: window.since_epoch, until: window.until_epoch };
    const plain = metrics.filter((m) => m !== FOLLOWS_METRIC);
    const out: Array<{ name: string; period: string; value: number | null; breakdown?: { follows: number; unfollows: number } }> = [];
    if (plain.length) {
      const raw = await ctx.graph.get<{ data?: GraphInsight[] }>(`${id}/insights`, { metric: plain.join(","), ...base });
      for (const m of raw.data ?? []) {
        out.push({ name: String(m.name), period: String(m.period), value: typeof m.total_value?.value === "number" ? m.total_value.value : null });
      }
    }
    if (metrics.includes(FOLLOWS_METRIC)) {
      const raw = await ctx.graph.get<{ data?: GraphInsight[] }>(`${id}/insights`, { metric: FOLLOWS_METRIC, breakdown: "follow_type", ...base });
      const m = raw.data?.[0];
      const results = m?.total_value?.breakdowns?.[0]?.results ?? [];
      const count = (key: string) => {
        const v = results.find((r) => r.dimension_values?.[0] === key)?.value;
        return typeof v === "number" ? v : 0;
      };
      const follows = count("FOLLOWER");
      const unfollows = count("NON_FOLLOWER");
      out.push(
        results.length
          ? { name: FOLLOWS_METRIC, period: String(m?.period ?? "day"), value: follows - unfollows, breakdown: { follows, unfollows } }
          : { name: FOLLOWS_METRIC, period: String(m?.period ?? "day"), value: null },
      );
    }
    return {
      query: { metrics, period: "day" as const, metric_type: "total_value" as const, ...window },
      retrieved_at: ctx.now().toISOString(),
      metrics: out,
    };
  },
});

const igMedia = z
  .object({
    id: z.string(),
    caption: z.string().optional(),
    media_type: z.string().optional(),
    media_product_type: z.string().optional(),
    permalink: z.string().optional(),
    timestamp: z.string().optional(),
    like_count: z.number().int().optional(),
    comments_count: z.number().int().optional(),
  })
  .strict();

export const instagramMediaList = defineAction({
  name: "instagram_media_list",
  title: "Instagram media list",
  description: "List recent Instagram media with permalink, likes, and comment counts. Pass next_cursor as after for the next page.",
  kind: "read",
  input: listInput,
  output: z.object({ items: z.array(igMedia), next_cursor: nextCursor }).strict(),
  run: async (input, ctx) => {
    const id = configured(ctx, "INSTAGRAM_USER_ID");
    const raw = await ctx.graph.get<GraphList>(`${id}/media`, {
      fields: Object.keys(igMedia.shape).join(","),
      limit: input.limit,
      after: input.after,
    });
    return {
      items: (raw.data ?? []).map((m) => pick(igMedia, m) as z.input<typeof igMedia>),
      next_cursor: cursorOf(raw),
    };
  },
});

const IG_MEDIA_DEFAULT_METRICS = ["views", "reach", "likes", "comments", "shares", "saved", "total_interactions"];

export const instagramMediaInsights = defineAction({
  name: "instagram_media_insights",
  title: "Instagram media insights",
  description: "Read lifetime insights for one Instagram media item.",
  kind: "read",
  input: z.object({ media_id: graphId, metrics: z.array(metricName).min(1).max(20).optional() }).strict(),
  output: z
    .object({
      media_id: z.string(),
      retrieved_at: z.string(),
      metrics: z.array(z.object({ name: z.string(), period: z.string(), value: z.number().nullable() }).strict()),
    })
    .strict(),
  run: async (input, ctx) => {
    const raw = await ctx.graph.get<{ data?: GraphInsight[] }>(`${input.media_id}/insights`, {
      metric: (input.metrics ?? IG_MEDIA_DEFAULT_METRICS).join(","),
    });
    return {
      media_id: input.media_id,
      retrieved_at: ctx.now().toISOString(),
      metrics: (raw.data ?? []).map((m) => {
        const value = m.values?.[0]?.value ?? m.total_value?.value;
        return { name: String(m.name), period: String(m.period), value: typeof value === "number" ? value : null };
      }),
    };
  },
});
