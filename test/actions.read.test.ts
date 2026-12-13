import { describe, expect, it } from "vitest";
import { registry } from "../src/actions";
import { runAction } from "../src/kit";
import { compareOverview, parityPassed } from "../src/parity";
import { ctxFor, env, fakeGraph, fixedNow } from "./helpers/fixtures";

const IG = env.INSTAGRAM_USER_ID!;
const PAGE = env.FACEBOOK_PAGE_ID!;

async function call(name: string, input: unknown, routes: Parameters<typeof fakeGraph>[0]) {
  const fetchFn = fakeGraph(routes);
  const result = await runAction(registry, name, input, ctxFor("viewer", fetchFn));
  // Page token 交換不是被測的 Graph 呼叫本身，另有 page-token.test.ts 專門驗。
  const urls = fetchFn.mock.calls
    .map((c) => new URL(String(c[0])))
    .filter((u) => u.searchParams.get("fields") !== "access_token");
  return { result, urls };
}

function data<T = Record<string, unknown>>(result: Awaited<ReturnType<typeof runAction>>): T {
  if (!result.ok) throw new Error(`expected ok, got ${JSON.stringify(result)}`);
  return result.data as T;
}

describe("instagram_profile", () => {
  it("requests the profile fields and keeps only known fields", async () => {
    const { result, urls } = await call("instagram_profile", {}, {
      [IG]: () => ({ id: IG, username: "example.business", followers_count: 1234, media_count: 42, ig_id: 999, extra: "x" }),
    });
    expect(urls[0]!.pathname).toBe(`/v24.0/${IG}`);
    expect(urls[0]!.searchParams.get("fields")).toContain("followers_count");
    expect(data(result)).toEqual({ id: IG, username: "example.business", followers_count: 1234, media_count: 42 });
  });

  it("leaves missing counts absent instead of zero", async () => {
    const { result } = await call("instagram_profile", {}, { [IG]: () => ({ id: IG, username: "u" }) });
    expect(data(result)).not.toHaveProperty("followers_count");
  });
});

describe("facebook_page_profile", () => {
  it("reads page basics", async () => {
    const { result, urls } = await call("facebook_page_profile", {}, {
      [PAGE]: () => ({ id: PAGE, name: "Example Business", followers_count: 987, fan_count: 950, category: "Bar" }),
    });
    expect(urls[0]!.searchParams.get("fields")).toContain("fan_count");
    expect(data(result)).toMatchObject({ id: PAGE, name: "Example Business", followers_count: 987, fan_count: 950 });
  });
});

describe("meta_business_overview", () => {
  it("combines FB and IG with retrieved_at and is parity-comparable", async () => {
    const { result } = await call("meta_business_overview", {}, {
      [IG]: () => ({ id: IG, username: "example.business", followers_count: 1234, media_count: 42 }),
      [PAGE]: () => ({ id: PAGE, name: "Example Business", followers_count: 987 }),
    });
    const overview = data(result);
    expect(overview).toMatchObject({ business_id: env.META_BUSINESS_ID, retrieved_at: fixedNow.toISOString() });
    const official = {
      instagram: { username: "example.business", followers: 1234, media_count: 42 },
      facebook: { name: "Example Business", followers: 987 },
    };
    const checks = compareOverview(official, { instagram: overview.instagram, facebook: overview.facebook_page });
    expect(parityPassed(checks)).toBe(true);
  });
});

describe("instagram_account_insights", () => {
  it("sends since/until as epoch bounds of whole days in REPORT_TIMEZONE and records the query", async () => {
    const { result, urls } = await call(
      "instagram_account_insights",
      { since: "2026-11-01", until: "2026-11-30", metrics: ["reach", "views"] },
      {
        [`${IG}/insights`]: () => ({
          data: [
            { name: "reach", period: "day", total_value: { value: 500 } },
            { name: "views", period: "day", total_value: { value: 9000 } },
          ],
        }),
      },
    );
    const q = urls[0]!.searchParams;
    // Asia/Taipei 是 UTC+8：11-01 00:00 台北＝10-31 16:00Z；until 送隔天 00:00（不含）。
    expect(q.get("since")).toBe(String(Date.parse("2026-10-31T16:00:00Z") / 1000));
    expect(q.get("until")).toBe(String(Date.parse("2026-11-30T16:00:00Z") / 1000));
    expect(q.get("metric")).toBe("reach,views");
    expect(q.get("metric_type")).toBe("total_value");
    expect(q.get("period")).toBe("day");
    expect(data(result)).toEqual({
      query: {
        metrics: ["reach", "views"],
        period: "day",
        metric_type: "total_value",
        since: "2026-11-01",
        until: "2026-11-30",
        timezone: "Asia/Taipei",
        since_epoch: Date.parse("2026-10-31T16:00:00Z") / 1000,
        until_epoch: Date.parse("2026-11-30T16:00:00Z") / 1000,
      },
      retrieved_at: fixedNow.toISOString(),
      metrics: [
        { name: "reach", period: "day", value: 500 },
        { name: "views", period: "day", value: 9000 },
      ],
    });
  });

  it("rejects until before since", async () => {
    const { result } = await call("instagram_account_insights", { since: "2026-11-30", until: "2026-11-01" }, {});
    expect(result).toMatchObject({ ok: false, code: "invalid_input" });
  });

  // follows_and_unfollows 不帶 breakdown 時 Graph 只回空值；官方 connector 的 follows／unfollows 就是 follow_type 的 FOLLOWER／NON_FOLLOWER（12-13 實測對上）。
  it("fetches follows_and_unfollows with breakdown=follow_type and returns follows, unfollows and net", async () => {
    const { result, urls } = await call(
      "instagram_account_insights",
      { since: "2026-12-05", until: "2026-12-11", metrics: ["reach", "follows_and_unfollows"] },
      {
        [`${IG}/insights`]: (url: URL) =>
          url.searchParams.get("breakdown") === "follow_type"
            ? {
                data: [
                  {
                    name: "follows_and_unfollows",
                    period: "day",
                    total_value: {
                      breakdowns: [
                        {
                          dimension_keys: ["follow_type"],
                          results: [
                            { dimension_values: ["FOLLOWER"], value: 6 },
                            { dimension_values: ["NON_FOLLOWER"], value: 12 },
                          ],
                        },
                      ],
                    },
                  },
                ],
              }
            : { data: [{ name: "reach", period: "day", total_value: { value: 669 } }] },
      },
    );
    expect(urls.map((u) => u.searchParams.get("metric"))).toEqual(["reach", "follows_and_unfollows"]);
    expect(data<{ metrics: unknown[] }>(result).metrics).toEqual([
      { name: "reach", period: "day", value: 669 },
      { name: "follows_and_unfollows", period: "day", value: -6, breakdown: { follows: 6, unfollows: 12 } },
    ]);
  });

  it("returns null value when Graph omits a requested metric value", async () => {
    const { result } = await call(
      "instagram_account_insights",
      { since: "2026-11-01", until: "2026-11-01", metrics: ["reach"] },
      { [`${IG}/insights`]: () => ({ data: [{ name: "reach", period: "day" }] }) },
    );
    expect(data<{ metrics: unknown[] }>(result).metrics).toEqual([{ name: "reach", period: "day", value: null }]);
  });
});

describe("instagram_media_list", () => {
  it("passes limit and cursor and returns next_cursor", async () => {
    const { result, urls } = await call("instagram_media_list", { limit: 2, after: "CURSOR1" }, {
      [`${IG}/media`]: () => ({
        data: [{ id: "m1", media_type: "IMAGE", like_count: 3, comments_count: 1, timestamp: "2026-12-01T10:00:00+0000" }],
        paging: { cursors: { after: "CURSOR2" }, next: "https://graph.facebook.com/next" },
      }),
    });
    expect(urls[0]!.searchParams.get("limit")).toBe("2");
    expect(urls[0]!.searchParams.get("after")).toBe("CURSOR1");
    expect(data(result)).toEqual({
      items: [{ id: "m1", media_type: "IMAGE", like_count: 3, comments_count: 1, timestamp: "2026-12-01T10:00:00+0000" }],
      next_cursor: "CURSOR2",
    });
  });

  it("has no next_cursor on the last page", async () => {
    const { result } = await call("instagram_media_list", {}, {
      [`${IG}/media`]: () => ({ data: [], paging: { cursors: { after: "X" } } }),
    });
    expect(data(result)).toEqual({ items: [], next_cursor: null });
  });
});

describe("instagram_media_insights", () => {
  it("reads lifetime values for one media", async () => {
    const { result, urls } = await call("instagram_media_insights", { media_id: "17900000000000001", metrics: ["reach", "saved"] }, {
      "17900000000000001/insights": () => ({
        data: [
          { name: "reach", period: "lifetime", values: [{ value: 120 }] },
          { name: "saved", period: "lifetime", values: [{ value: 4 }] },
        ],
      }),
    });
    expect(urls[0]!.searchParams.get("metric")).toBe("reach,saved");
    expect(data(result)).toEqual({
      media_id: "17900000000000001",
      retrieved_at: fixedNow.toISOString(),
      metrics: [
        { name: "reach", period: "lifetime", value: 120 },
        { name: "saved", period: "lifetime", value: 4 },
      ],
    });
  });

  it("rejects media ids that could change the Graph path", async () => {
    const { result } = await call("instagram_media_insights", { media_id: "../me/accounts" }, {});
    expect(result).toMatchObject({ ok: false, code: "invalid_input" });
  });
});

describe("facebook_page_posts", () => {
  it("flattens reaction/comment summaries into counts", async () => {
    const { result } = await call("facebook_page_posts", { limit: 1 }, {
      [`${PAGE}/posts`]: () => ({
        data: [
          {
            id: `${PAGE}_1`,
            message: "今晚見",
            created_time: "2026-12-01T10:00:00+0000",
            shares: { count: 2 },
            reactions: { data: [], summary: { total_count: 15 } },
            comments: { data: [], summary: { total_count: 3 } },
          },
        ],
      }),
    });
    expect(data(result)).toEqual({
      items: [
        { id: `${PAGE}_1`, message: "今晚見", created_time: "2026-12-01T10:00:00+0000", shares_count: 2, reactions_count: 15, comments_count: 3 },
      ],
      next_cursor: null,
    });
  });
});

describe("facebook_page_insights", () => {
  it("records the query window and timezone with the metric values", async () => {
    const { result, urls } = await call(
      "facebook_page_insights",
      { period: "day", since: "2026-11-01", until: "2026-11-02", metrics: ["page_post_engagements"] },
      {
        [`${PAGE}/insights`]: () => ({
          data: [
            {
              name: "page_post_engagements",
              period: "day",
              values: [
                { value: 7, end_time: "2026-11-01T08:00:00+0000" },
                { value: 9, end_time: "2026-11-02T08:00:00+0000" },
              ],
            },
          ],
        }),
      },
    );
    expect(urls[0]!.searchParams.get("period")).toBe("day");
    expect(data(result)).toEqual({
      query: {
        metrics: ["page_post_engagements"],
        period: "day",
        since: "2026-11-01",
        until: "2026-11-02",
        timezone: "Asia/Taipei",
        since_epoch: Date.parse("2026-10-31T16:00:00Z") / 1000,
        until_epoch: Date.parse("2026-11-02T16:00:00Z") / 1000,
      },
      retrieved_at: fixedNow.toISOString(),
      metrics: [
        {
          name: "page_post_engagements",
          period: "day",
          values: [
            { value: 7, end_time: "2026-11-01T08:00:00+0000" },
            { value: 9, end_time: "2026-11-02T08:00:00+0000" },
          ],
        },
      ],
    });
  });
});

describe("graph errors surface as graph_error without the token", () => {
  it("maps a Graph permission error", async () => {
    const fetchFn = async () =>
      Response.json({ error: { message: "(#10) Requires instagram_manage_insights", code: 10, type: "OAuthException", fbtrace_id: "t" } }, { status: 403 });
    const result = await runAction(registry, "instagram_profile", {}, ctxFor("viewer", fetchFn as typeof fetch));
    expect(result).toMatchObject({ ok: false, code: "graph_error", graph: { status: 403, code: 10 } });
    expect(JSON.stringify(result)).not.toContain(env.META_ACCESS_TOKEN);
  });
});
