import { readFile } from "node:fs/promises";

const [snapshotPath, overviewPath] = process.argv.slice(2);
if (!snapshotPath || !overviewPath) {
  console.error(
    "Usage: node scripts/compare-overview.mjs scripts/official-snapshot.example.json overview.json",
  );
  process.exit(2);
}

const snapshot = JSON.parse(await readFile(snapshotPath, "utf8"));
const overview = JSON.parse(await readFile(overviewPath, "utf8"));

const checks = [
  {
    label: "Instagram username",
    expected: snapshot.instagram.username,
    actual: overview.instagram?.username,
  },
  {
    label: "Instagram followers",
    expected: snapshot.instagram.followers_count,
    actual: overview.instagram?.followers_count,
  },
  {
    label: "Instagram media count",
    expected: snapshot.instagram.media_count,
    actual: overview.instagram?.media_count,
  },
  {
    label: "Facebook Page name",
    expected: snapshot.facebook.name,
    actual: overview.facebook_page?.name,
  },
  {
    label: "Facebook followers",
    expected: snapshot.facebook.followers_count,
    actual:
      overview.facebook_page?.followers_count ?? overview.facebook_page?.fan_count,
  },
];

let failed = false;
for (const check of checks) {
  const ok = check.expected === check.actual;
  if (!ok) failed = true;
  console.log(
    `${ok ? "PASS" : "DIFF"} ${check.label}: official=${check.expected} worker=${check.actual}`,
  );
}

console.log(
  "\nNote: follower counts can move between reads. Insights must be compared with the same metric name, period, timezone, and retrieval time; Meta may delay or restate insight values.",
);
process.exit(failed ? 1 : 0);
