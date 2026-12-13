import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// 一鍵部署畫面會逐項問 wrangler.toml 的 vars 與 .dev.vars.example 的密鑰；
// 每一項都要有 package.json 的說明，一般人才知道要填什麼。
const read = (p: string): string => readFileSync(p, "utf8");

function varsOf(toml: string): string[] {
  const block = toml.split(/^\[vars\]\s*$/m)[1]?.split(/^\[/m)[0] ?? "";
  return [...block.matchAll(/^([A-Z][A-Z0-9_]*)\s*=/gm)].map((m) => m[1]!);
}

describe("Deploy to Cloudflare button", () => {
  const descriptions = JSON.parse(read("package.json")).cloudflare.bindings as Record<string, { description?: string }>;
  const vars = varsOf(read("wrangler.toml"));
  const secrets = [...read(".dev.vars.example").matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map((m) => m[1]!);

  it("finds the vars and secrets it is checking", () => {
    expect(vars).toContain("ALLOW_WRITES");
    expect(secrets).toEqual(["MCP_API_KEY", "META_ACCESS_TOKEN"]);
  });

  it("describes every var, secret, and the D1 binding", () => {
    for (const name of [...vars, ...secrets, "DB"]) expect(descriptions[name]?.description, name).toBeTruthy();
  });

  it("does not describe bindings the deploy screen will never show", () => {
    for (const name of Object.keys(descriptions)) expect([...vars, ...secrets, "DB"], name).toContain(name);
  });

  it("keeps writes off and the shared key read-only by default", () => {
    const toml = read("wrangler.toml");
    expect(toml).toMatch(/^ALLOW_WRITES = "false"$/m);
    expect(toml).toMatch(/^MCP_API_KEY_ROLE = "viewer"$/m);
  });
});
