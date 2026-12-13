import type { Env } from "./env";

export type GraphParams = Record<string, string | number | boolean | undefined | null>;

export class MetaGraphError extends Error {
  readonly status: number;
  readonly meta: { type?: string; code?: number; error_subcode?: number; fbtrace_id?: string };

  constructor(message: string, status: number, meta: MetaGraphError["meta"]) {
    super(message);
    this.name = "MetaGraphError";
    this.status = status;
    this.meta = meta;
  }
}

const pageTokenCache = new Map<string, string>();

export function resetPageTokenCache(): void {
  pageTokenCache.clear();
}

export function requireConfig(env: Env, names: Array<keyof Env>): void {
  const missing = names.filter((name) => !env[name]);
  if (missing.length) throw new Error(`Missing Worker configuration: ${missing.join(", ")}`);
}

function pruneParams(params: GraphParams): Array<[string, string]> {
  return Object.entries(params).flatMap(([k, v]) =>
    v === undefined || v === null || v === "" ? [] : [[k, String(v)] as [string, string]],
  );
}

export type TokenClass = "read" | "content" | "inbox";

// 讀取用 META_ACCESS_TOKEN；發文、私訊可各給一把權限較小的 token（#15），沒設就沿用 META_ACCESS_TOKEN。
const TOKEN_VAR = { read: "META_ACCESS_TOKEN", content: "META_CONTENT_TOKEN", inbox: "META_INBOX_TOKEN" } as const;

export class GraphClient {
  constructor(
    private readonly env: Env,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly tokenClass: TokenClass = "read",
  ) {}

  forClass(tokenClass: TokenClass): GraphClient {
    return new GraphClient(this.env, this.fetchFn, tokenClass);
  }

  private systemToken(): string {
    const dedicated = this.env[TOKEN_VAR[this.tokenClass]];
    if (dedicated) return dedicated;
    requireConfig(this.env, ["META_ACCESS_TOKEN"]);
    return this.env.META_ACCESS_TOKEN!;
  }

  version(): string {
    return this.env.META_GRAPH_VERSION || "v24.0";
  }

  async get<T = Record<string, unknown>>(path: string, params: GraphParams, token?: string): Promise<T> {
    const url = new URL(`https://graph.facebook.com/${this.version()}/${path}`);
    for (const [k, v] of pruneParams(params)) url.searchParams.set(k, v);
    return this.send<T>(url.toString(), { method: "GET" }, token);
  }

  async delete<T = Record<string, unknown>>(path: string, token?: string): Promise<T> {
    return this.send<T>(`https://graph.facebook.com/${this.version()}/${path}`, { method: "DELETE" }, token);
  }

  async post<T = Record<string, unknown>>(path: string, params: GraphParams, token?: string): Promise<T> {
    return this.send<T>(
      `https://graph.facebook.com/${this.version()}/${path}`,
      {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(pruneParams(params)).toString(),
      },
      token,
    );
  }

  // Page 的 posts／insights／發文要 Page token；system user token 只用來換它。
  // 換到的 token 存在 isolate 記憶體，key 含 system token，換 token 後自然失效。
  async pageToken(pageId: string): Promise<string> {
    const key = `${this.systemToken()}\u0000${pageId}`;
    const cached = pageTokenCache.get(key);
    if (cached) return cached;
    const raw = await this.get<{ access_token?: unknown }>(pageId, { fields: "access_token" });
    if (typeof raw.access_token !== "string" || !raw.access_token) {
      throw new MetaGraphError(
        "Page access token was not returned. Check that the system user is assigned to this Page and the token has pages_show_list.",
        403,
        {},
      );
    }
    pageTokenCache.set(key, raw.access_token);
    return raw.access_token;
  }

  // token 只放 Authorization header：放 query string 會被 Cloudflare log、錯誤訊息與 proxy 記下來。
  private async send<T>(url: string, init: RequestInit, tokenOverride?: string): Promise<T> {
    const systemToken = this.systemToken();
    const token = tokenOverride ?? systemToken;
    const headers = new Headers(init.headers);
    headers.set("accept", "application/json");
    headers.set("authorization", `Bearer ${token}`);
    const fetchFn = this.fetchFn;
    const response = await fetchFn(url, { ...init, headers });
    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    const error = body.error as Record<string, unknown> | undefined;
    if (!response.ok || error) {
      const message = String(error?.message || `Meta Graph API HTTP ${response.status}`).replaceAll(token, "[redacted]").replaceAll(systemToken, "[redacted]");
      const meta: MetaGraphError["meta"] = {};
      if (typeof error?.type === "string") meta.type = error.type;
      if (typeof error?.code === "number") meta.code = error.code;
      if (typeof error?.error_subcode === "number") meta.error_subcode = error.error_subcode;
      if (typeof error?.fbtrace_id === "string") meta.fbtrace_id = error.fbtrace_id;
      throw new MetaGraphError(message, response.status, meta);
    }
    return body as T;
  }
}
