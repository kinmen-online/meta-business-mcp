import { describe, expect, it } from "vitest";
import { registry } from "../src/actions";
import { runAction } from "../src/kit";
import { handleRequest } from "../src/mcp";
import { ctxFor, env, fakeGraph } from "./helpers/fixtures";

describe("/health guides first-time setup", () => {
  it("lists what is missing, in the order a new user should fix it", async () => {
    const res = await handleRequest(new Request("https://w.example/health"), {});
    const body = (await res.json()) as { ready: boolean; missing: string[]; next_step: string };
    expect(body.ready).toBe(false);
    expect(body.missing).toEqual(["MCP_API_KEY", "META_ACCESS_TOKEN", "FACEBOOK_PAGE_ID", "INSTAGRAM_USER_ID"]);
    expect(body.next_step).toMatch(/MCP_API_KEY/);
  });

  it("after secrets are set, points to meta_discover_assets for the IDs", async () => {
    const res = await handleRequest(new Request("https://w.example/health"), {
      MCP_API_KEY: "k",
      META_ACCESS_TOKEN: "t",
    });
    const body = (await res.json()) as { missing: string[]; next_step: string };
    expect(body.missing).toEqual(["FACEBOOK_PAGE_ID", "INSTAGRAM_USER_ID"]);
    expect(body.next_step).toMatch(/meta_discover_assets/);
  });

  it("is ready when everything required is set", async () => {
    const res = await handleRequest(new Request("https://w.example/health"), env);
    expect(await res.json()).toMatchObject({ ready: true, missing: [] });
  });
});

describe("meta_discover_assets", () => {
  it("is admin-only", async () => {
    const result = await runAction(registry, "meta_discover_assets", {}, ctxFor("viewer"));
    expect(result).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("works before Page/IG IDs are configured and lists Pages with their linked Instagram account", async () => {
    const fetchFn = fakeGraph({
      "me/accounts": (url) => {
        expect(url.searchParams.get("fields")).toBe("id,name,instagram_business_account{id,username}");
        return {
          data: [
            { id: "222222222222222", name: "Example Business", instagram_business_account: { id: "33333333333333333", username: "example.business" } },
            { id: "444444444444444", name: "No IG Page" },
          ],
        };
      },
    });
    const result = await runAction(
      registry,
      "meta_discover_assets",
      {},
      ctxFor("admin", fetchFn, { FACEBOOK_PAGE_ID: undefined, INSTAGRAM_USER_ID: undefined }),
    );
    expect(result).toEqual({
      ok: true,
      data: {
        pages: [
          { facebook_page_id: "222222222222222", name: "Example Business", instagram_user_id: "33333333333333333", instagram_username: "example.business" },
          { facebook_page_id: "444444444444444", name: "No IG Page", instagram_user_id: null, instagram_username: null },
        ],
        hint: "Set FACEBOOK_PAGE_ID and INSTAGRAM_USER_ID in the Worker variables to one of these pages.",
      },
    });
  });

  it("missing-ID errors tell the user how to find the ID", async () => {
    const result = await runAction(registry, "instagram_profile", {}, ctxFor("viewer", fakeGraph({}), { INSTAGRAM_USER_ID: undefined }));
    expect(result).toMatchObject({ ok: false, code: "error" });
    if (!result.ok) expect(result.error).toMatch(/meta_discover_assets/);
  });
});
