-- 只存路由用的 metadata，不存訊息內文（#14）。mid 當主鍵讓 Meta 重送自動去重。
CREATE TABLE IF NOT EXISTS webhook_events (
  mid TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  sender_id TEXT NOT NULL,
  recipient_id TEXT NOT NULL,
  event_time TEXT NOT NULL,
  is_echo INTEGER NOT NULL DEFAULT 0,
  received_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_webhook_events_event_time ON webhook_events (event_time DESC);
