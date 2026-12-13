import { describe, expect, it } from "vitest";
import { z } from "zod";
import { registry } from "../src/actions";
import { minRoleFor, runAction } from "../src/kit";
import { ctxFor, fakeGraph } from "./helpers/fixtures";

describe("action registry is the single source of truth", () => {
  it("has unique snake_case names", () => {
    const names = registry.map((a) => a.name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^[a-z][a-z0-9_]+$/);
  });

  it("covers the M1 read capabilities and keeps the existing write tools", () => {
    const names = registry.map((a) => a.name).sort();
    expect(names).toEqual(
      [
        "facebook_comment_hide",
      "facebook_comment_reply",
      "facebook_comments_list",
        "facebook_page_insights",
        "facebook_page_post",
        "facebook_page_posts",
        "facebook_page_profile",
        "instagram_account_insights",
      "instagram_carousel_publish",
        "instagram_comment_hide",
      "instagram_comment_reply",
      "instagram_comments_list",
      "instagram_conversation_messages",
      "instagram_message_send",
      "instagram_media_delete",
        "instagram_media_insights",
        "instagram_media_list",
        "instagram_profile",
        "instagram_publish",
        "meta_business_overview",
        "meta_discover_assets",
        "meta_health",
      "meta_webhook_recent",
      ].sort(),
    );
  });

  it.each(registry.map((a) => [a.name, a] as const))(
    "%s input rejects unknown keys",
    (_name, action) => {
      const probe = action.input.safeParse({ __unknown_key__: 1 });
      expect(probe.success).toBe(false);
      if (!probe.success) {
        expect(probe.error.issues.some((i: z.core.$ZodIssue) => i.code === "unrecognized_keys")).toBe(true);
      }
    },
  );

  it.each(registry.map((a) => [a.name, a] as const))(
    "%s output schema is strict",
    (_name, action) => {
      expect(action.output).toBeInstanceOf(z.ZodObject);
      expect((action.output as z.ZodObject).def.catchall?._zod.def.type).toBe("never");
    },
  );

  it("every write action requires confirm=true in its input", () => {
    for (const action of registry.filter((a) => a.kind === "write")) {
      const shape = (action.input as z.ZodObject).shape as Record<string, z.ZodType>;
      expect(shape.confirm, action.name).toBeDefined();
      expect(shape.confirm?.safeParse(false).success, action.name).toBe(false);
      expect(shape.confirm?.safeParse(true).success, action.name).toBe(true);
    }
  });

  it("derives the minimum role from kind instead of a hand-kept list", () => {
    expect(minRoleFor("read")).toBe("viewer");
    expect(minRoleFor("write")).toBe("editor");
    expect(minRoleFor("admin")).toBe("admin");
  });
});

describe("runAction", () => {
  it("returns not_found for names outside the registry", async () => {
    const result = await runAction(registry, "delete_everything", {}, ctxFor("admin"));
    expect(result).toMatchObject({ ok: false, code: "not_found" });
  });

  it("returns invalid_input with issue paths instead of throwing", async () => {
    const result = await runAction(
      registry,
      "instagram_account_insights",
      { since: "2026/11/01", until: "2026-11-30" },
      ctxFor("viewer"),
    );
    expect(result).toMatchObject({ ok: false, code: "invalid_input" });
    if (!result.ok) expect(result.issues?.[0]?.path).toBe("since");
  });

  it("blocks writes centrally when ALLOW_WRITES is not true, before calling Graph", async () => {
    const fetchFn = fakeGraph({});
    const result = await runAction(
      registry,
      "facebook_page_post",
      { message: "今晚見", confirm: true },
      ctxFor("editor", fetchFn),
    );
    expect(result).toMatchObject({ ok: false, code: "writes_disabled" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("validates output against the action's output schema", async () => {
    const fetchFn = fakeGraph({
      "33333333333333333": () => ({ id: "33333333333333333", username: "example.business", followers_count: 12 }),
    });
    const result = await runAction(registry, "instagram_profile", {}, ctxFor("viewer", fetchFn));
    expect(result.ok).toBe(true);
  });
});
