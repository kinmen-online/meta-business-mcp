import type { Env } from "./env";

export type WebhookEvent = {
  mid: string;
  platform: string;
  sender_id: string;
  recipient_id: string;
  event_time: string;
  is_echo: boolean;
};

export interface WebhookStore {
  // 回傳實際新增的筆數；同一個 mid 重送（Meta 會重試）不重複寫。
  record(events: WebhookEvent[]): Promise<number>;
  recent(limit: number): Promise<WebhookEvent[]>;
}

export function memoryWebhookStore(): WebhookStore {
  const rows = new Map<string, WebhookEvent>();
  return {
    async record(events) {
      let added = 0;
      for (const e of events) if (!rows.has(e.mid)) (rows.set(e.mid, e), added++);
      return added;
    },
    async recent(limit) {
      return [...rows.values()].sort((a, b) => b.event_time.localeCompare(a.event_time)).slice(0, limit);
    },
  };
}

export function d1WebhookStore(db: D1Database | undefined): WebhookStore | undefined {
  if (!db) return undefined;
  return {
    async record(events) {
      if (!events.length) return 0;
      const results = await db.batch(
        events.map((e) =>
          db
            .prepare(
              "INSERT OR IGNORE INTO webhook_events (mid, platform, sender_id, recipient_id, event_time, is_echo, received_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(e.mid, e.platform, e.sender_id, e.recipient_id, e.event_time, e.is_echo ? 1 : 0, new Date().toISOString()),
        ),
      );
      return results.reduce((n, r) => n + (r.meta.changes ?? 0), 0);
    },
    async recent(limit) {
      const { results } = await db
        .prepare("SELECT mid, platform, sender_id, recipient_id, event_time, is_echo FROM webhook_events ORDER BY event_time DESC LIMIT ?")
        .bind(limit)
        .all<Omit<WebhookEvent, "is_echo"> & { is_echo: number }>();
      return results.map((r) => ({ ...r, is_echo: r.is_echo === 1 }));
    },
  };
}

const encoder = new TextEncoder();

// 逐位元比較，避免用字串比對洩漏前綴吻合長度的時間差。
function timingSafeEqual(a: string, b: string): boolean {
  const x = encoder.encode(a);
  const y = encoder.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

async function expectedSignature(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(body)));
  return "sha256=" + [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
}

type Messaging = {
  sender?: { id?: string };
  recipient?: { id?: string };
  timestamp?: number;
  message?: { mid?: string; is_echo?: boolean };
};

// 只取路由需要的 metadata；訊息內文、附件一律不落地（#14：bodies off by default）。
function extractEvents(payload: unknown): WebhookEvent[] {
  const p = payload as { object?: string; entry?: Array<{ messaging?: Messaging[] }> };
  const platform = p.object === "page" ? "facebook" : (p.object ?? "unknown");
  const out: WebhookEvent[] = [];
  for (const entry of p.entry ?? []) {
    for (const m of entry.messaging ?? []) {
      if (!m.message?.mid || !m.sender?.id || !m.recipient?.id) continue;
      out.push({
        mid: m.message.mid,
        platform,
        sender_id: m.sender.id,
        recipient_id: m.recipient.id,
        event_time: new Date(m.timestamp ?? Date.now()).toISOString(),
        is_echo: m.message.is_echo === true,
      });
    }
  }
  return out;
}

export async function handleWebhook(request: Request, env: Env, store: WebhookStore | undefined): Promise<Response> {
  // 兩把都沒設就當作沒開這個功能，不透露端點存在。
  if (!env.META_APP_SECRET || !env.META_WEBHOOK_VERIFY_TOKEN) return Response.json({ error: "not_found" }, { status: 404 });

  if (request.method === "GET") {
    const q = new URL(request.url).searchParams;
    const ok = q.get("hub.mode") === "subscribe" && timingSafeEqual(q.get("hub.verify_token") ?? "", env.META_WEBHOOK_VERIFY_TOKEN);
    return ok ? new Response(q.get("hub.challenge") ?? "", { status: 200 }) : new Response("forbidden", { status: 403 });
  }
  if (request.method !== "POST") return new Response("method not allowed", { status: 405 });

  const body = await request.text();
  const given = request.headers.get("x-hub-signature-256") ?? "";
  if (!timingSafeEqual(given, await expectedSignature(env.META_APP_SECRET, body))) {
    return new Response("invalid signature", { status: 401 });
  }
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return new Response("bad request", { status: 400 });
  }
  const events = extractEvents(payload);
  if (events.length && store) await store.record(events);
  return new Response("ok", { status: 200 });
}
