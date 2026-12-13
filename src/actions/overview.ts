import { z } from "zod";
import type { Env } from "../env";
import { defineAction } from "../kit";
import { reportTimezone } from "../time";
import { empty, graphId } from "./common";
import { fbPage, readFacebookPage } from "./facebook";
import { igProfile, readInstagramProfile } from "./instagram";

export const metaBusinessOverview = defineAction({
  name: "meta_business_overview",
  title: "Business overview",
  description: "Read the configured Facebook Page and Instagram profile basics and follower counts in one call (parity baseline).",
  kind: "read",
  input: empty,
  output: z
    .object({ business_id: z.string().nullable(), facebook_page: fbPage, instagram: igProfile, retrieved_at: z.string() })
    .strict(),
  run: async (_input, ctx) => {
    const [facebook_page, instagram] = await Promise.all([readFacebookPage(ctx), readInstagramProfile(ctx)]);
    const overview = { business_id: ctx.env.META_BUSINESS_ID || null, facebook_page, instagram, retrieved_at: ctx.now().toISOString() };
    if (ctx.env.DB) {
      await ctx.env.DB.prepare("INSERT INTO snapshots (kind, payload_json, created_at) VALUES (?, ?, ?)")
        .bind("business_overview", JSON.stringify(overview), overview.retrieved_at)
        .run();
    }
    return overview;
  },
});

export const metaHealth = defineAction({
  name: "meta_health",
  title: "Health",
  description: "Check Worker and Meta configuration as booleans, without exposing secret values.",
  kind: "admin",
  input: empty,
  output: z
    .object({
      ok: z.literal(true),
      ready: z.boolean(),
      missing: z.array(z.string()),
      next_step: z.string(),
      mode: z.enum(["read_only", "read_write_guarded"]),
      graph_version: z.string(),
      report_timezone: z.string(),
      configured: z
        .object({
          mcp_api_key: z.boolean(),
          meta_access_token: z.boolean(),
          meta_content_token: z.boolean(),
          meta_inbox_token: z.boolean(),
          facebook_page_id: z.boolean(),
          instagram_user_id: z.boolean(),
          business_id: z.boolean(),
          d1: z.boolean(),
          cloudflare_access: z.boolean(),
        })
        .strict(),
    })
    .strict(),
  run: async (_input, ctx) => healthOf(ctx.env, ctx.graph.version()),
});

export function healthOf(env: Env, graphVersion: string) {
  const missing = requiredSettings(env).filter((name) => !env[name]);
  return {
    ok: true as const,
    ready: missing.length === 0,
    missing,
    next_step: nextStep(missing),
    mode: env.ALLOW_WRITES === "true" ? ("read_write_guarded" as const) : ("read_only" as const),
    graph_version: graphVersion,
    report_timezone: reportTimezone(env.REPORT_TIMEZONE),
    configured: {
      mcp_api_key: Boolean(env.MCP_API_KEY),
      meta_access_token: Boolean(env.META_ACCESS_TOKEN),
      meta_content_token: Boolean(env.META_CONTENT_TOKEN),
      meta_inbox_token: Boolean(env.META_INBOX_TOKEN),
      facebook_page_id: Boolean(env.FACEBOOK_PAGE_ID),
      instagram_user_id: Boolean(env.INSTAGRAM_USER_ID),
      business_id: Boolean(env.META_BUSINESS_ID),
      d1: Boolean(env.DB),
      cloudflare_access: env.REQUIRE_CF_ACCESS === "true",
    },
  };
}

// 順序就是新手要處理的順序：先能連上（key），再能讀 Meta（token），最後指定資產（ID）。
function requiredSettings(env: Env): Array<keyof Env> {
  const auth: Array<keyof Env> = env.REQUIRE_CF_ACCESS === "true" ? ["CF_ACCESS_TEAM_DOMAIN", "CF_ACCESS_AUD"] : ["MCP_API_KEY"];
  return [...auth, "META_ACCESS_TOKEN", "FACEBOOK_PAGE_ID", "INSTAGRAM_USER_ID"];
}

function nextStep(missing: Array<keyof Env>): string {
  const first = missing[0];
  if (!first) return "Ready. Connect your MCP client to /mcp with the MCP_API_KEY bearer token.";
  if (first === "MCP_API_KEY") return "Set the MCP_API_KEY secret in the Worker settings (Settings → Variables and Secrets).";
  if (first === "META_ACCESS_TOKEN") return "Set the META_ACCESS_TOKEN secret to a Meta system user token for your own Meta App.";
  if (first === "FACEBOOK_PAGE_ID" || first === "INSTAGRAM_USER_ID") {
    return "Call the meta_discover_assets tool (needs MCP_API_KEY_ROLE=admin) to list your Pages and Instagram IDs, then set FACEBOOK_PAGE_ID and INSTAGRAM_USER_ID.";
  }
  return `Set ${first} in the Worker settings.`;
}

type RawAccount = { id?: string; name?: string; instagram_business_account?: { id?: string; username?: string } };

export const metaDiscoverAssets = defineAction({
  name: "meta_discover_assets",
  title: "Discover Page and Instagram IDs",
  description:
    "First-time setup: list the Facebook Pages this token can manage and the Instagram professional account linked to each, so you know which FACEBOOK_PAGE_ID and INSTAGRAM_USER_ID to configure.",
  kind: "admin",
  input: empty,
  output: z
    .object({
      pages: z.array(
        z
          .object({
            facebook_page_id: graphId,
            name: z.string().nullable(),
            instagram_user_id: graphId.nullable(),
            instagram_username: z.string().nullable(),
          })
          .strict(),
      ),
      hint: z.string(),
    })
    .strict(),
  run: async (_input, ctx) => {
    const raw = await ctx.graph.get<{ data?: RawAccount[] }>("me/accounts", {
      fields: "id,name,instagram_business_account{id,username}",
    });
    return {
      pages: (raw.data ?? []).map((p) => ({
        facebook_page_id: String(p.id),
        name: p.name ?? null,
        instagram_user_id: p.instagram_business_account?.id ?? null,
        instagram_username: p.instagram_business_account?.username ?? null,
      })),
      hint: "Set FACEBOOK_PAGE_ID and INSTAGRAM_USER_ID in the Worker variables to one of these pages.",
    };
  },
});
