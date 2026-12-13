import { z } from "zod";
import { defineAction } from "../kit";
import { d1WebhookStore } from "../webhook";

export const metaWebhookRecent = defineAction({
  name: "meta_webhook_recent",
  title: "Recent Meta webhook messages (metadata only)",
  description:
    "Admin only. List recent incoming message events received by the Meta webhook: sender id (IGSID/PSID), recipient, time, platform. Never includes message text.",
  kind: "admin",
  input: z.object({ limit: z.number().int().min(1).max(50).optional() }).strict(),
  output: z
    .object({
      items: z.array(
        z
          .object({
            mid: z.string(),
            platform: z.string(),
            sender_id: z.string(),
            recipient_id: z.string(),
            event_time: z.string(),
            is_echo: z.boolean(),
          })
          .strict(),
      ),
    })
    .strict(),
  run: async (input, ctx) => {
    const store = ctx.webhooks ?? d1WebhookStore(ctx.env.DB);
    if (!store) throw new Error("D1 binding DB is not configured; webhook events are not stored");
    return { items: await store.recent(input.limit ?? 20) };
  },
});
