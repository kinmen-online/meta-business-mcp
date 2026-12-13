import { vi } from "vitest";
import type { Env } from "../../src/env";
import { GraphClient } from "../../src/graph";
import type { Actor, Ctx } from "../../src/kit";

// 假 ID 與假 token：不可換成真實資產，repo 會公開。
export const env: Env = {
  MCP_API_KEY: "test-mcp-key",
  META_ACCESS_TOKEN: "test-meta-token-should-never-leak",
  META_GRAPH_VERSION: "v24.0",
  META_BUSINESS_ID: "111111111111111",
  FACEBOOK_PAGE_ID: "222222222222222",
  INSTAGRAM_USER_ID: "33333333333333333",
  REPORT_TIMEZONE: "Asia/Taipei",
  ALLOW_WRITES: "false",
};

export const PAGE_TOKEN = "test-page-token-should-never-leak";

export type Route = (url: URL, init?: RequestInit) => unknown;

// 依 Graph path 回假資料，並記錄每次呼叫，contract test 用它檢查 path／params。
export function fakeGraph(routes: Record<string, Route>) {
  const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const path = url.pathname.replace(/^\/v[\d.]+\//, "");
    // Page token 交換：GET /{page-id}?fields=access_token。測試沒自訂時一律回同一把假 Page token。
    if (/^\d+$/.test(path) && url.searchParams.get("fields") === "access_token" && !routes[`${path}?access_token`]) {
      return Response.json({ id: path, access_token: PAGE_TOKEN });
    }
    const route = routes[path];
    if (!route) return Response.json({ error: { message: `no route ${path}`, code: 803 } }, { status: 404 });
    return Response.json(route(url, init));
  });
  return fetchFn;
}

export const fixedNow = new Date("2026-12-13T04:00:00.000Z");

export function ctxFor(
  role: Actor["role"],
  fetchFn: typeof fetch = fakeGraph({}),
  overrides: { [K in keyof Env]?: Env[K] | undefined } = {},
): Ctx {
  const e = { ...env, ...overrides } as Env;
  return {
    env: e,
    graph: new GraphClient(e, fetchFn),
    now: () => fixedNow,
    actor: { id: `${role}@example.com`, role, auth: "bearer" },
    sleep: async () => {},
  };
}
