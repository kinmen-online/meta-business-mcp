import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { registry } from "../src/actions";
import { minRoleOf } from "../src/kit";

// README 的 tool 表是一般人部署後第一個看的地方；新增 tool 忘了更新曾讓表少了 7 個。
describe("README MCP tools table", () => {
  const readme = readFileSync("README.md", "utf8");
  const rows = new Map(
    [...readme.matchAll(/^\| `([a-z_]+)` \| (\w+) \| (\w+) \|$/gm)].map((m) => [m[1]!, { kind: m[2]!, role: m[3]! }]),
  );

  it("lists every registry tool with its kind and minimum role, and nothing else", () => {
    expect([...rows.keys()].sort()).toEqual(registry.map((a) => a.name).sort());
    for (const a of registry) expect(rows.get(a.name)).toEqual({ kind: a.kind, role: minRoleOf(a) });
  });
});
