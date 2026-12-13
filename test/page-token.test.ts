import { beforeEach, describe, expect, it } from "vitest";
import { registry } from "../src/actions";
import { resetPageTokenCache } from "../src/graph";
import { runAction } from "../src/kit";
import { PAGE_TOKEN, ctxFor, env, fakeGraph } from "./helpers/fixtures";

const PAGE = env.FACEBOOK_PAGE_ID!;
const IG = env.INSTAGRAM_USER_ID!;

const authOf = (call: unknown[]) => new Headers((call[1] as RequestInit | undefined)?.headers).get("authorization");
const urlOf = (call: unknown[]) => new URL(String(call[0]));

beforeEach(() => resetPageTokenCache());

describe("Page token resolver", () => {
  it("exchanges the system token for a Page token once per isolate and uses it for Page actions", async () => {
    const fetchFn = fakeGraph({
      [PAGE]: () => ({ id: PAGE, name: "Example Business" }),
      [`${PAGE}/posts`]: () => ({ data: [] }),
      [`${PAGE}/insights`]: () => ({ data: [] }),
    });
    const ctx = ctxFor("viewer", fetchFn);
    await runAction(registry, "facebook_page_profile", {}, ctx);
    await runAction(registry, "facebook_page_posts", {}, ctx);
    await runAction(registry, "facebook_page_insights", {}, ctx);

    const calls = fetchFn.mock.calls as unknown[][];
    const exchanges = calls.filter((c) => urlOf(c).searchParams.get("fields") === "access_token");
    expect(exchanges).toHaveLength(1);
    expect(authOf(exchanges[0]!)).toBe(`Bearer ${env.META_ACCESS_TOKEN}`);
    for (const c of calls.filter((c) => !exchanges.includes(c))) {
      expect(authOf(c)).toBe(`Bearer ${PAGE_TOKEN}`);
    }
    for (const c of calls) {
      expect(String(c[0])).not.toContain(env.META_ACCESS_TOKEN!);
      expect(String(c[0])).not.toContain(PAGE_TOKEN);
    }
  });

  it("keeps Instagram actions on the configured system token", async () => {
    const fetchFn = fakeGraph({ [IG]: () => ({ id: IG, username: "u" }) });
    await runAction(registry, "instagram_profile", {}, ctxFor("viewer", fetchFn));
    const calls = fetchFn.mock.calls as unknown[][];
    expect(calls).toHaveLength(1);
    expect(authOf(calls[0]!)).toBe(`Bearer ${env.META_ACCESS_TOKEN}`);
  });

  it("uses the Page token for Page writes", async () => {
    const fetchFn = fakeGraph({ [`${PAGE}/feed`]: () => ({ id: `${PAGE}_1` }) });
    await runAction(registry, "facebook_page_post", { message: "hi", confirm: true }, ctxFor("editor", fetchFn, { ALLOW_WRITES: "true" }));
    const post = (fetchFn.mock.calls as unknown[][]).find((c) => (c[1] as RequestInit).method === "POST")!;
    expect(authOf(post)).toBe(`Bearer ${PAGE_TOKEN}`);
  });

  it("classifies a failed exchange as a Graph error with diagnostics and no tokens", async () => {
    const fetchFn = async () =>
      Response.json(
        { error: { message: "(#100) Missing pages_show_list", type: "OAuthException", code: 100, error_subcode: 33, fbtrace_id: "tr" } },
        { status: 400 },
      );
    const result = await runAction(registry, "facebook_page_profile", {}, ctxFor("viewer", fetchFn as typeof fetch));
    expect(result).toMatchObject({ ok: false, code: "graph_error", graph: { status: 400, code: 100, error_subcode: 33, fbtrace_id: "tr" } });
    expect(JSON.stringify(result)).not.toContain(env.META_ACCESS_TOKEN!);
  });

  it("treats an exchange response without access_token as a permission Graph error", async () => {
    const fetchFn = fakeGraph({ [`${PAGE}?access_token`]: () => ({ id: PAGE }), [PAGE]: () => ({ id: PAGE }) });
    const result = await runAction(registry, "facebook_page_profile", {}, ctxFor("viewer", fetchFn));
    expect(result).toMatchObject({ ok: false, code: "graph_error" });
    if (!result.ok) expect(result.error).toMatch(/Page access token/);
  });
});

describe("default Page metrics", () => {
  it("drops deprecated page_impressions_unique and uses the lead-approved defaults", async () => {
    const fetchFn = fakeGraph({ [`${PAGE}/insights`]: () => ({ data: [] }) });
    await runAction(registry, "facebook_page_insights", {}, ctxFor("viewer", fetchFn));
    const insightsCall = (fetchFn.mock.calls as unknown[][]).find((c) => urlOf(c).pathname.endsWith("/insights"))!;
    expect(urlOf(insightsCall).searchParams.get("metric")).toBe(
      "page_media_view,page_total_media_view_unique,page_post_engagements,page_views_total",
    );
  });
});
