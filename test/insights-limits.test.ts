import { describe, expect, it } from "vitest";
import { registry } from "../src/actions";
import { runAction } from "../src/kit";
import { ctxFor, env, fakeGraph } from "./helpers/fixtures";

const IG = env.INSTAGRAM_USER_ID!;
const PAGE = env.FACEBOOK_PAGE_ID!;

async function run(name: string, input: unknown) {
  const fetchFn = fakeGraph({ [`${IG}/insights`]: () => ({ data: [] }), [`${PAGE}/insights`]: () => ({ data: [] }) });
  const result = await runAction(registry, name, input, ctxFor("viewer", fetchFn));
  return { result, fetchFn };
}

describe("insights date-range limits (lead review on #2)", () => {
  it("IG account insights allow 30 inclusive days", async () => {
    const { result } = await run("instagram_account_insights", { since: "2026-11-01", until: "2026-11-30" });
    expect(result.ok).toBe(true);
  });

  it("IG account insights reject 31 inclusive days before calling Graph", async () => {
    const { result, fetchFn } = await run("instagram_account_insights", { since: "2026-11-01", until: "2026-12-01" });
    expect(result).toMatchObject({ ok: false, code: "invalid_input" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("FB Page insights allow 90 inclusive days and reject 91", async () => {
    expect((await run("facebook_page_insights", { period: "day", since: "2026-09-01", until: "2026-11-29" })).result.ok).toBe(true);
    const { result } = await run("facebook_page_insights", { period: "day", since: "2026-09-01", until: "2026-11-30" });
    expect(result).toMatchObject({ ok: false, code: "invalid_input" });
  });

  it("IG default metrics drop deprecated profile_views and website_clicks", async () => {
    const { fetchFn } = await run("instagram_account_insights", { since: "2026-11-01", until: "2026-11-02" });
    const requested = fetchFn.mock.calls.flatMap((c) => new URL(String(c[0])).searchParams.get("metric")?.split(",") ?? []);
    expect(requested.sort()).toEqual(
      ["views", "reach", "accounts_engaged", "total_interactions", "follows_and_unfollows", "profile_links_taps"].sort(),
    );
  });
});
