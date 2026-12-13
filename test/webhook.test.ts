import { describe, expect, it } from "vitest";
import { registry } from "../src/actions";
import { runAction } from "../src/kit";
import { handleWebhook, memoryWebhookStore } from "../src/webhook";
import { ctxFor, env } from "./helpers/fixtures";

const IG = env.INSTAGRAM_USER_ID!;
const SECRET = "test-app-secret-not-real";
const VERIFY = "test-verify-token-not-real";
const hookEnv = { ...env, META_APP_SECRET: SECRET, META_WEBHOOK_VERIFY_TOKEN: VERIFY };
const URL_ = "https://w.example/webhooks/meta";

async function sign(body: string, secret = SECRET) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
  return "sha256=" + [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const igMessage = (mid: string, text = "Test test") =>
  JSON.stringify({
    object: "instagram",
    entry: [{ id: IG, time: 1765600000000, messaging: [{ sender: { id: "9001" }, recipient: { id: IG }, timestamp: 1765600000000, message: { mid, text } }] }],
  });

const post = async (body: string, signature?: string) =>
  new Request(URL_, { method: "POST", body, headers: { "content-type": "application/json", "x-hub-signature-256": signature ?? (await sign(body)) } });

describe("Meta webhook verification handshake (M3 #14)", () => {
  it("echoes hub.challenge when the verify token matches", async () => {
    const res = await handleWebhook(new Request(`${URL_}?hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=12345`), hookEnv, memoryWebhookStore());
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("12345");
  });

  it("rejects a wrong verify token", async () => {
    const res = await handleWebhook(new Request(`${URL_}?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=1`), hookEnv, memoryWebhookStore());
    expect(res.status).toBe(403);
  });

  it("is disabled (404) when the webhook secrets are not configured", async () => {
    const res = await handleWebhook(new Request(`${URL_}?hub.mode=subscribe&hub.verify_token=x&hub.challenge=1`), env, memoryWebhookStore());
    expect(res.status).toBe(404);
  });
});

describe("Meta webhook events (M3 #14)", () => {
  it("rejects a bad signature and stores nothing", async () => {
    const store = memoryWebhookStore();
    const body = igMessage("m1");
    const res = await handleWebhook(await post(body, await sign(body, "wrong-secret")), hookEnv, store);
    expect(res.status).toBe(401);
    expect(await store.recent(10)).toEqual([]);
  });

  it("stores sender metadata without the message body and dedupes by mid", async () => {
    const store = memoryWebhookStore();
    const body = igMessage("m1", "secret customer text");
    expect((await handleWebhook(await post(body), hookEnv, store)).status).toBe(200);
    expect((await handleWebhook(await post(body), hookEnv, store)).status).toBe(200);
    const rows = await store.recent(10);
    expect(rows).toEqual([
      { mid: "m1", platform: "instagram", sender_id: "9001", recipient_id: IG, event_time: "2025-12-13T04:26:40.000Z", is_echo: false },
    ]);
    expect(JSON.stringify(rows)).not.toContain("secret customer text");
  });

  it("acknowledges non-message events with 200 and stores nothing", async () => {
    const store = memoryWebhookStore();
    const body = JSON.stringify({ object: "instagram", entry: [{ id: "1", time: 1, changes: [{ field: "comments", value: {} }] }] });
    expect((await handleWebhook(await post(body), hookEnv, store)).status).toBe(200);
    expect(await store.recent(10)).toEqual([]);
  });
});

describe("meta_webhook_recent admin tool (M3 #14)", () => {
  it("admin sees recent senders, never bodies", async () => {
    const store = memoryWebhookStore();
    await handleWebhook(await post(igMessage("m2")), hookEnv, store);
    const ctx = { ...ctxFor("admin"), webhooks: store };
    const result = await runAction(registry, "meta_webhook_recent", { limit: 5 }, ctx);
    expect(result).toMatchObject({ ok: true, data: { items: [{ mid: "m2", sender_id: "9001", platform: "instagram" }] } });
  });

  it("editor and viewer cannot call it", async () => {
    for (const role of ["editor", "viewer"] as const) {
      const result = await runAction(registry, "meta_webhook_recent", {}, { ...ctxFor(role), webhooks: memoryWebhookStore() });
      expect(result).toMatchObject({ ok: false });
    }
  });
});
