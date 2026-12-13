import { describe, expect, it, vi } from "vitest";
import { GraphClient, MetaGraphError } from "../src/graph";
import { env } from "./helpers/fixtures";

describe("GraphClient", () => {
  // Workers 的全域 fetch 被當成物件方法呼叫（this 不是 globalThis）會丟 Illegal invocation；實機 wrangler dev 踩過。
  it("calls fetch without binding this to the client", async () => {
    const fetchFn = vi.fn(function (this: unknown) {
      if (this !== undefined && this !== globalThis) throw new TypeError("Illegal invocation");
      return Promise.resolve(Response.json({ id: "1" }));
    });
    await expect(new GraphClient(env, fetchFn as unknown as typeof fetch).get("me", {})).resolves.toEqual({ id: "1" });
  });

  it("sends the token in the Authorization header, never in the URL", async () => {
    const fetchFn = vi.fn(async () => Response.json({ id: "1" }));
    await new GraphClient(env, fetchFn).get("me", { fields: "id" });
    const [input, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    const url = new URL(input);
    expect(url.searchParams.has("access_token")).toBe(false);
    expect(input).not.toContain(env.META_ACCESS_TOKEN);
    expect(new Headers(init.headers).get("authorization")).toBe(`Bearer ${env.META_ACCESS_TOKEN}`);
  });

  it("uses the configured Graph version and drops empty params", async () => {
    const fetchFn = vi.fn(async () => Response.json({}));
    await new GraphClient(env, fetchFn).get("123/insights", { metric: "reach", since: undefined, until: "" });
    const url = new URL(String((fetchFn.mock.calls[0] as unknown[])[0]));
    expect(url.pathname).toBe("/v24.0/123/insights");
    expect([...url.searchParams.keys()]).toEqual(["metric"]);
  });

  it("posts form bodies with the token in the header only", async () => {
    const fetchFn = vi.fn(async () => Response.json({ id: "p" }));
    await new GraphClient(env, fetchFn).post("123/feed", { message: "hi" });
    const init = (fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.method).toBe("POST");
    expect(String(init.body)).toBe("message=hi");
    expect(new Headers(init.headers).get("authorization")).toBe(`Bearer ${env.META_ACCESS_TOKEN}`);
  });

  it("turns Graph errors into MetaGraphError with diagnostics and without the token", async () => {
    const fetchFn = vi.fn(async () =>
      Response.json(
        {
          error: {
            message: `Invalid OAuth access token ${env.META_ACCESS_TOKEN}`,
            type: "OAuthException",
            code: 190,
            error_subcode: 463,
            fbtrace_id: "trace123",
          },
        },
        { status: 400 },
      ),
    );
    const err = await new GraphClient(env, fetchFn).get("me", {}).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MetaGraphError);
    const graphErr = err as MetaGraphError;
    expect(graphErr.status).toBe(400);
    expect(graphErr.meta).toEqual({ type: "OAuthException", code: 190, error_subcode: 463, fbtrace_id: "trace123" });
    expect(JSON.stringify({ m: graphErr.message, meta: graphErr.meta })).not.toContain(env.META_ACCESS_TOKEN);
  });

  it("fails clearly when the token is not configured", async () => {
    const { META_ACCESS_TOKEN: _t, ...noToken } = env;
    await expect(new GraphClient(noToken, vi.fn()).get("me", {})).rejects.toThrow(/META_ACCESS_TOKEN/);
  });
});
