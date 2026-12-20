export interface Env {
  MCP_API_KEY?: string;
  // 持 MCP_API_KEY 的呼叫者拿到的角色；沒設或打錯一律 viewer。
  MCP_API_KEY_ROLE?: string;
  // 給 agent／connector 用的另一把 key，Cloudflare Access 開啟時也能用；不設就不啟用。
  SERVICE_API_KEY?: string;
  SERVICE_API_KEY_ROLE?: string;
  // 寫進 audit_log 的 actor 會是 service:<label>，和員工 email 分開。
  SERVICE_API_KEY_LABEL?: string;
  // service key 能用的 tool（逗號分隔，@content＝內容小編組合）；不設＝一個都不能用。
  SERVICE_API_KEY_TOOLS?: string;
  // 多把 service key：SERVICE_KEY_<NAME>（secret）＋ SERVICE_KEY_<NAME>_ROLE ＋ SERVICE_KEY_<NAME>_TOOLS。
  // NAME 只能大寫英數、不含底線，這樣 _ROLE／_TOOLS 的值永遠不會被當成 key。
  [key: `SERVICE_KEY_${string}`]: string | undefined;
  // 公開隱私權頁上的聯絡方式；不設就請讀者私訊粉專。
  PRIVACY_CONTACT?: string;
  META_ACCESS_TOKEN?: string;
  // 選用：發文／留言用、私訊用的較小權限 token；沒設就用 META_ACCESS_TOKEN。
  META_CONTENT_TOKEN?: string;
  META_INBOX_TOKEN?: string;
  META_GRAPH_VERSION?: string;
  META_BUSINESS_ID?: string;
  FACEBOOK_PAGE_ID?: string;
  INSTAGRAM_USER_ID?: string;
  // IANA 時區（例：Asia/Taipei）。insights 的 since/until 日期以這個時區的整天解讀。
  REPORT_TIMEZONE?: string;
  ALLOW_WRITES?: string;
  REQUIRE_CF_ACCESS?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  ADMIN_EMAILS?: string;
  EDITOR_EMAILS?: string;
  VIEWER_EMAILS?: string;
  // 兩把都設了才啟用 /webhooks/meta。
  META_APP_SECRET?: string;
  META_WEBHOOK_VERIFY_TOKEN?: string;
  DB?: D1Database;
}
