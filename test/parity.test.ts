import { describe, expect, it } from "vitest";
import { compareOverview, parityPassed } from "../src/parity";

const official = {
  instagram: { username: "example.business", followers: 1234, media_count: 42 },
  facebook: { name: "Example Business", followers: 987 },
};

describe("official connector parity", () => {
  it("passes when self-hosted overview matches official snapshot", () => {
    const checks = compareOverview(official, {
      instagram: { username: "example.business", followers_count: 1234, media_count: 42 },
      facebook: { name: "Example Business", followers_count: 987 },
    });
    expect(parityPassed(checks)).toBe(true);
  });

  it("allows small follower movement between reads", () => {
    const checks = compareOverview(official, {
      instagram: { username: "example.business", followers_count: 1237, media_count: 42 },
      facebook: { name: "Example Business", followers_count: 985 },
    });
    expect(parityPassed(checks)).toBe(true);
    expect(checks.find((check) => check.field === "instagram.followers_count")?.note).toBe(
      "diff=3",
    );
  });

  it("fails when identity or counts materially differ", () => {
    const checks = compareOverview(official, {
      instagram: { username: "wrong", followers_count: 2000, media_count: 100 },
      facebook: { name: "Example Business", followers_count: 987 },
    });
    expect(parityPassed(checks)).toBe(false);
    expect(checks.filter((check) => check.status === "diff")).toHaveLength(3);
  });

  it("marks missing Graph fields instead of treating them as zero", () => {
    const checks = compareOverview(official, {
      instagram: { username: "example.business" },
      facebook: { name: "Example Business", followers_count: 987 },
    });
    expect(checks.find((check) => check.field === "instagram.followers_count")?.status).toBe(
      "missing",
    );
  });
});
