import { describe, expect, it } from "vitest";
// 假洩漏字串用拼接，避免這個測試檔自己被掃描命中。
const REAL_LOOKING_ID = ["104829", "384756123"].join("");
const REAL_EMAIL = ["boss", "realshop.tw"].join("@");

import { PUBLIC_EXCLUDE, isExcluded, scanText } from "../release/scan";

describe("public release scan", () => {
  it("flags Graph-length numeric IDs but allows obvious fixtures", () => {
    expect(scanText("a.ts", `PAGE="${REAL_LOOKING_ID}"`, [])).toHaveLength(1);
    expect(scanText("a.ts", 'PAGE="222222222222222" IG="17900000000000001"', [])).toEqual([]);
  });

  it("flags Meta tokens", () => {
    expect(scanText("a.ts", "token EAAB" + "x".repeat(40), [])[0]?.rule).toBe("meta_token");
  });

  it("flags non-example emails only", () => {
    expect(scanText("a.md", "mail owner@example.com", [])).toEqual([]);
    expect(scanText("a.md", `mail ${REAL_EMAIL}`, [])[0]?.rule).toBe("email");
  });

  it("flags local denylist terms case-insensitively with line numbers", () => {
    const hits = scanText("a.md", "line one\nour Shop ACME page", ["acme"]);
    expect(hits).toEqual([{ file: "a.md", line: 2, rule: "denylist", match: "ACME" }]);
  });

  it("an empty denylist still catches generic leaks (no pass on empty set)", () => {
    expect(scanText("a.md", REAL_EMAIL, []).length).toBeGreaterThan(0);
  });

  it("excludes case-study and private dev files from the public tree", () => {
    for (const f of ["TUTORIAL-DRAFT.md", "CLAUDE.md", "docs/claude-code-collaboration.md", "release/denylist.local.txt", "docs/test-log.md", "docs/parity-results.md", "docs/process-lead.md"]) {
      expect(isExcluded(f)).toBe(true);
    }
    expect(isExcluded("src/kit.ts")).toBe(false);
    expect(PUBLIC_EXCLUDE.length).toBeGreaterThan(0);
  });
});

describe("deploy button rewrite", () => {
  it("points the Deploy to Cloudflare button at the public repo", async () => {
    const { rewriteDeployUrl } = await import("../release/scan");
    const md = "[![Deploy](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/dev-org/private-repo)";
    expect(rewriteDeployUrl(md, "acme-oss/meta-business-mcp")).toContain(
      "?url=https://github.com/acme-oss/meta-business-mcp)",
    );
    expect(rewriteDeployUrl(md, "acme-oss/meta-business-mcp")).not.toContain("dev-org");
  });

  it("rejects a malformed owner/name", async () => {
    const { rewriteDeployUrl } = await import("../release/scan");
    expect(() => rewriteDeployUrl("x", "not a repo")).toThrow();
  });
});

describe("issue #8 extra rules", () => {
  const HOME = ["", "Users", "someone", "repo"].join("/");
  it("flags absolute local paths", () => {
    expect(scanText("a.md", `see ${HOME}/file`, [])[0]?.rule).toBe("local_path");
    expect(scanText("a.md", `see ${["", "home", "dev"].join("/")}/x and C:\\Users\\dev\\x`, []).map((h) => h.rule)).toEqual(["local_path", "local_path"]);
  });

  it("flags secret assignments with real-looking values but not placeholders", () => {
    const line = ["META_ACCESS_TOKEN", "=", "a1b2c3d4e5f6a7b8c9d0e1f2"].join("");
    expect(scanText(".dev.vars.example", line, [])[0]?.rule).toBe("secret_assignment");
    expect(scanText(".dev.vars.example", "META_ACCESS_TOKEN=\nMCP_API_KEY=replace-with-a-long-random-key", [])).toEqual([]);
  });

  it("forbids private files by name", async () => {
    const { forbiddenFiles } = await import("../release/scan");
    expect(
      forbiddenFiles([".dev.vars", ".env", ".wrangler/state/x", "scripts/official-snapshot.json", "scripts/official-snapshot.example.json", "src/kit.ts"]),
    ).toEqual([".dev.vars", ".env", ".wrangler/state/x", "scripts/official-snapshot.json"]);
  });
});

describe("intentional public names", () => {
  it("LICENSE may carry the copyright holder even if the name is on the denylist", async () => {
    const { scanTree } = await import("../release/scan");
    const { mkdtempSync, writeFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { tmpdir } = await import("node:os");
    const dir = mkdtempSync(join(tmpdir(), "scan-"));
    writeFileSync(join(dir, "LICENSE"), "Copyright (c) 2026 Jane Holder");
    writeFileSync(join(dir, "README.md"), "maintained by Jane Holder");
    expect(scanTree(dir, ["LICENSE", "README.md"], ["Jane Holder"]).map((h) => h.file)).toEqual(["README.md"]);
  });
});

describe("report redaction (lead review on #7)", () => {
  it("never prints the full matched value", async () => {
    const { formatHit } = await import("../release/scan");
    const secret = ["EAAB", "q".repeat(40)].join("");
    const line = formatHit({ file: "a.ts", line: 3, rule: "meta_token", match: secret });
    expect(line).not.toContain(secret);
    expect(line).toBe(`a.ts:3 meta_token EAAB…qq <redacted:${secret.length}>`);
  });

  it("short matches show no characters at all", async () => {
    const { formatHit } = await import("../release/scan");
    expect(formatHit({ file: "b.md", line: 1, rule: "denylist", match: "abc" })).toBe("b.md:1 denylist <redacted:3>");
  });
});
