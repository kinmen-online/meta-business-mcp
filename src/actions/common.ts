import { z } from "zod";
import type { Ctx } from "../kit";
import { dayStartEpoch, isCalendarDate, nextDay, reportTimezone } from "../time";

export const metricName = z.string().regex(/^[a-z0-9_]+$/);
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .refine(isCalendarDate, "Not a real calendar date");
// Graph 物件 ID 只會是數字或 數字_數字；限制格式避免 "../me/accounts" 這類值改到別的 path。
export const graphId = z.string().regex(/^\d+(_\d+)?$/, "Must be a Graph object id");
export const nextCursor = z.string().nullable();

export const empty = z.object({}).strict();

export const listInput = z
  .object({
    limit: z.number().int().min(1).max(50).default(10),
    after: z.string().min(1).optional().describe("Cursor from a previous next_cursor"),
  })
  .strict();

export function configured(ctx: Ctx, name: "INSTAGRAM_USER_ID" | "FACEBOOK_PAGE_ID"): string {
  const value = ctx.env[name];
  if (!value) {
    throw new Error(`Missing Worker configuration: ${name}. Run the meta_discover_assets tool to find it, then set it in the Worker variables.`);
  }
  return value;
}

// since／until 是報表時區裡的「整天、含頭含尾」；送給 Graph 的 until 是隔天 00:00（不含）。
export function windowQuery(since: string, until: string, ctx: Ctx) {
  const timezone = reportTimezone(ctx.env.REPORT_TIMEZONE);
  return {
    since,
    until,
    timezone,
    since_epoch: dayStartEpoch(since, timezone),
    until_epoch: dayStartEpoch(nextDay(until), timezone),
  };
}

export const windowQueryShape = {
  since: isoDate,
  until: isoDate,
  timezone: z.string(),
  since_epoch: z.number().int(),
  until_epoch: z.number().int(),
};

export function cursorOf(raw: { paging?: { next?: string; cursors?: { after?: string } } }): string | null {
  return raw.paging?.next ? (raw.paging.cursors?.after ?? null) : null;
}

export type GraphList = { data?: unknown[]; paging?: { next?: string; cursors?: { after?: string } } };
export type GraphInsight = {
  name?: string;
  period?: string;
  total_value?: {
    value?: unknown;
    breakdowns?: Array<{ dimension_keys?: string[]; results?: Array<{ dimension_values?: string[]; value?: unknown }> }>;
  };
  values?: Array<{ value?: unknown; end_time?: string }>;
};

export function inclusiveDays(since: string, until: string): number {
  return Math.round((Date.parse(`${until}T00:00:00Z`) - Date.parse(`${since}T00:00:00Z`)) / 86_400_000) + 1;
}
