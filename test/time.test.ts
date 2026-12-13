import { describe, expect, it } from "vitest";
import { registry } from "../src/actions";
import { runAction } from "../src/kit";
import { dayStartEpoch } from "../src/time";
import { ctxFor } from "./helpers/fixtures";

const iso = (epoch: number) => new Date(epoch * 1000).toISOString();

describe("dayStartEpoch", () => {
  it("fixed-offset zone", () => {
    expect(iso(dayStartEpoch("2026-11-01", "Asia/Taipei"))).toBe("2026-10-31T16:00:00.000Z");
  });

  it("UTC", () => {
    expect(iso(dayStartEpoch("2026-11-01", "UTC"))).toBe("2026-11-01T00:00:00.000Z");
  });

  it("ordinary DST zone on a normal day", () => {
    expect(iso(dayStartEpoch("2026-07-01", "America/New_York"))).toBe("2026-07-01T04:00:00.000Z");
  });

  // 智利 2026-09-06 當地 00:00 不存在（直接跳到 01:00），一天的起點是 01:00 -03 ＝ 04:00Z。
  it("uses the first valid instant when local midnight is skipped", () => {
    expect(iso(dayStartEpoch("2026-09-06", "America/Santiago"))).toBe("2026-09-06T04:00:00.000Z");
  });

  it("day after a skipped midnight is normal again", () => {
    expect(iso(dayStartEpoch("2026-09-07", "America/Santiago"))).toBe("2026-09-07T03:00:00.000Z");
  });
});

describe("calendar date validation", () => {
  it.each(["2026-02-30", "2026-13-01", "2026-04-31", "2025-02-29"])("rejects %s", async (bad) => {
    const result = await runAction(registry, "instagram_account_insights", { since: bad, until: bad }, ctxFor("viewer"));
    expect(result).toMatchObject({ ok: false, code: "invalid_input" });
  });

  it("accepts a leap day", async () => {
    const result = await runAction(
      registry,
      "facebook_page_insights",
      { since: "2028-02-29", until: "2028-02-29", period: "day" },
      ctxFor("viewer"),
    );
    // 沒有假 Graph route 會是 graph_error，重點是不是 invalid_input。
    expect(result).not.toMatchObject({ code: "invalid_input" });
  });
});
