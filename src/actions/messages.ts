import { z } from "zod";
import { defineAction } from "../kit";
import { configured, graphId } from "./common";

const confirm = z.literal(true).describe("Must be true after a human approves this exact recipient and text");

type GraphMessage = { id: string; created_time?: string; from?: { id?: string; username?: string }; message?: string };

export const instagramConversationMessages = defineAction({
  name: "instagram_conversation_messages",
  title: "Read one Instagram DM conversation",
  description:
    "Read recent messages of the Instagram DM conversation with one user (IGSID, e.g. from meta_webhook_recent). Editor or admin only. Listing all conversations needs Meta Advanced Access and is not offered.",
  kind: "read",
  minRole: "editor",
  token: "inbox",
  input: z.object({ user_id: graphId.describe("Instagram-scoped user id (IGSID)"), limit: z.number().int().min(1).max(50).optional() }).strict(),
  output: z
    .object({
      conversation_id: z.string().nullable(),
      messages: z.array(
        z
          .object({
            id: z.string(),
            created_time: z.string().optional(),
            from_id: z.string().optional(),
            from_username: z.string().optional(),
            text: z.string().optional(),
          })
          .strict(),
      ),
    })
    .strict(),
  run: async (input, ctx) => {
    const page = configured(ctx, "FACEBOOK_PAGE_ID");
    const token = await ctx.graph.pageToken(page);
    const raw = await ctx.graph.get<{ data?: Array<{ id: string; messages?: { data?: GraphMessage[] } }> }>(
      `${page}/conversations`,
      {
        platform: "instagram",
        user_id: input.user_id,
        fields: `id,updated_time,messages.limit(${input.limit ?? 20}){id,created_time,from,message}`,
      },
      token,
    );
    const conv = raw.data?.[0];
    if (!conv) return { conversation_id: null, messages: [] };
    const messages = (conv.messages?.data ?? []).map((m) => ({
      id: m.id,
      ...(m.created_time ? { created_time: m.created_time } : {}),
      ...(m.from?.id ? { from_id: m.from.id } : {}),
      ...(m.from?.username ? { from_username: m.from.username } : {}),
      ...(m.message !== undefined ? { text: m.message } : {}),
    }));
    return { conversation_id: conv.id, messages };
  },
});

export const instagramMessageSend = defineAction({
  name: "instagram_message_send",
  title: "Send Instagram DM",
  description:
    "Send one text DM to an Instagram user (IGSID) as the business account, inside Meta's messaging window. Requires ALLOW_WRITES=true and confirm=true after a human approves the exact recipient and text. Returns ids only; the text is never stored.",
  kind: "write",
  token: "inbox",
  input: z.object({ recipient_id: graphId.describe("Instagram-scoped user id (IGSID)"), text: z.string().min(1).max(1000), confirm }).strict(),
  // 審計記錄的是輸出，所以輸出只放 ID，不放訊息內文。
  output: z.object({ recipient_id: z.string(), message_id: z.string() }).strict(),
  run: async (input, ctx) => {
    const page = configured(ctx, "FACEBOOK_PAGE_ID");
    const token = await ctx.graph.pageToken(page);
    const sent = await ctx.graph.post<{ recipient_id?: string; message_id?: string }>(
      `${page}/messages`,
      { recipient: JSON.stringify({ id: input.recipient_id }), message: JSON.stringify({ text: input.text }) },
      token,
    );
    if (!sent.message_id) throw new Error("Meta did not return a message_id; the message may not have been sent");
    return { recipient_id: sent.recipient_id ?? input.recipient_id, message_id: sent.message_id };
  },
});
