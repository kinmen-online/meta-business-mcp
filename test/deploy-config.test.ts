import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Deploy to Cloudflare 按鈕直接讀這三個檔：.dev.vars.example 的每一行都會被當成 secret 問使用者，
// package.json 的 cloudflare.bindings 是畫面上的說明文字。三者不一致，一般人就部署不起來。
const read = (p: string): string => readFileSync(join(import.meta.dirname, "..", p), "utf8");

const secretNames = read(".dev.vars.example")
  .split("\n")
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith("#"))
  .map((l) => l.split("=")[0]!.trim());

const wrangler = read("wrangler.toml");
const varsBlock = wrangler.split("[vars]")[1]!.split(/\n\[/)[0]!;
const varNames = [...varsBlock.matchAll(/^([A-Z_]+)\s*=/gm)].map((m) => m[1]!);
const pkg = JSON.parse(read("package.json")) as {
  scripts: Record<string, string>;
  cloudflare?: { bindings?: Record<string, { description?: string }> };
};

describe("one-click deploy configuration", () => {
  it(".dev.vars.example lists only the real secrets", () => {
    expect(secretNames.sort()).toEqual(["MCP_API_KEY", "META_ACCESS_TOKEN"]);
  });

  it("no secret is also declared as a plain var", () => {
    for (const name of secretNames) expect(varNames).not.toContain(name);
  });

  it("every var, secret and the D1 binding has a description for the deploy screen", () => {
    const bindings = pkg.cloudflare?.bindings ?? {};
    for (const name of [...secretNames, ...varNames, "DB"]) {
      expect(bindings[name]?.description, name).toBeTruthy();
    }
  });

  it("declares D1 without a database_id so the button provisions it", () => {
    expect(wrangler).toMatch(/\[\[d1_databases\]\][^[]*binding\s*=\s*"DB"/);
    expect(wrangler).not.toMatch(/^\s*database_id\s*=/m);
  });

  // 第一次部署時 D1 由 wrangler deploy 自動建立；先套 migration 會找不到資料庫（12-13 用乾淨匯出版實測失敗）。
  it("deploy script deploys first (provisioning D1), then applies migrations by binding name", () => {
    expect(pkg.scripts.deploy).toBe("wrangler deploy && wrangler d1 migrations apply DB --remote");
  });

  it("writes stay off in the template", () => {
    expect(varsBlock).toMatch(/^ALLOW_WRITES\s*=\s*"false"/m);
  });
});
