import { describe, expect, it } from "vitest";
import { assertSafeEndpoint } from "../scripts/mcp-guard";

describe("mcp-call endpoint guard (lead review on #10)", () => {
  it.each(["https://meta-business-mcp.example.workers.dev/mcp", "http://127.0.0.1:8787/mcp", "http://localhost:8787/mcp", "http://[::1]:8787/mcp"])(
    "allows %s",
    (url) => expect(() => assertSafeEndpoint(url)).not.toThrow(),
  );

  it.each(["http://example.com/mcp", "http://10.0.0.5:8787/mcp", "ftp://127.0.0.1/mcp", "not a url", "http://localhost.evil.com/mcp"])(
    "rejects %s before any request",
    (url) => expect(() => assertSafeEndpoint(url)).toThrow(/https|loopback|invalid/i),
  );
});
