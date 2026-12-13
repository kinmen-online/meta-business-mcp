// 呼叫本機或已部署 Worker 的一個 MCP tool，把 structuredContent 印成 JSON。
// 金鑰從環境變數讀（node --env-file=.dev.vars），不接受命令列參數，避免進 shell 歷史。
// 用法：node --env-file=.dev.vars scripts/mcp-call.ts <tool> ['{"json":"args"}'] [url]
import { assertSafeEndpoint } from "./mcp-guard.ts";

const [tool, argsJson = "{}", endpoint = "http://127.0.0.1:8787/mcp"] = process.argv.slice(2);
if (!tool) {
  console.error("usage: node --env-file=.dev.vars scripts/mcp-call.ts <tool> [json-args] [url]");
  process.exit(2);
}
const key = process.env.MCP_API_KEY;
if (!key) {
  console.error("MCP_API_KEY is not set; run with --env-file=.dev.vars");
  process.exit(2);
}

let url: URL;
try {
  url = assertSafeEndpoint(endpoint);
} catch (e) {
  console.error((e as Error).message);
  process.exit(2);
}

const res = await fetch(url, {
  method: "POST",
  headers: {
    authorization: `Bearer ${key}`,
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
  },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: JSON.parse(argsJson) } }),
});
const text = await res.text();
// Streamable HTTP 可能回 SSE；取最後一個 data: 行。
const payload = text.includes("data:")
  ? text.split("\n").filter((l: string) => l.startsWith("data:")).map((l: string) => l.slice(5).trim()).at(-1)
  : text;
const msg = JSON.parse(payload ?? "{}");
if (!res.ok || msg.error) {
  console.error(`HTTP ${res.status}`, JSON.stringify(msg.error ?? msg));
  process.exit(1);
}
const result = msg.result ?? {};
if (result.isError) {
  console.error(result.content?.map((c: { text?: string }) => c.text).join("\n"));
  process.exit(1);
}
console.log(JSON.stringify(result.structuredContent ?? result, null, 2));
