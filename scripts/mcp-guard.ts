const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

// Bearer key 只能送到 HTTPS 或本機；打錯網址時要在送出前就擋下，不能讓 key 跑到外部的明文連線。
export function assertSafeEndpoint(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("invalid endpoint URL");
  }
  if (url.protocol === "https:") return url;
  if (url.protocol === "http:" && LOOPBACK.has(url.hostname)) return url;
  throw new Error(`refusing to send the MCP key to ${url.protocol}//${url.host}: use https or a loopback http URL`);
}
