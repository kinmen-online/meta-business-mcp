# Meta Business MCP（自架 OSS）

一個給大家自架的開源 Cloudflare Worker：讓 Claude Code 透過 remote MCP（Streamable HTTP）查詢自己 Facebook Page 與 Instagram 的 Graph API 資料，也能延伸成自己的 Dashboard。

設計原則：

- **自架、單租戶**：每個人用自己的 Meta App、system user token 與 Cloudflare 帳號部署，不把 token 交給第三方服務。
- **整包 Cloudflare**：TypeScript strict、Zod strict、Cloudflare agents MCP、Wrangler、可選 D1。
- **先唯讀、寫入受控**：insights 先跑通；發文與回留言預設關閉，需 `ALLOW_WRITES=true` 與 `confirm=true`。
- **教學友善**：README 與教學草稿記錄建 App、system user、token、部署與數字比對流程，敏感值一律遮罩。

## One-click deploy（一般人照著做）

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/kinmen-online/meta-business-mcp)

你需要：一個 Cloudflare 帳號（免費方案即可）、一個 GitHub 帳號，以及自己的 Meta App 和 system user token。

**不熟 Meta 後台也沒關係**：把 [`skills/meta-app-setup/SKILL.md`](skills/meta-app-setup/SKILL.md) 交給你自己的 AI agent（Claude、Codex、Muse 都可以），請它「照這份帶我設定」。它會一步一步帶你建 Meta App、system user、唯讀 token，再填進 Cloudflare，最後用 `/health` 驗收。登入、按同意、複製 token 都由你自己操作；token 直接貼進 Cloudflare，**不要貼給 agent**。

1. 按上面的按鈕。Cloudflare 會在你的 GitHub 建一份 repo 副本，並自動建立 D1 資料庫。
2. 部署畫面會問兩個 secret：
   - `MCP_API_KEY`：你自己設一組長密碼，之後 AI 用它連線。可用 `openssl rand -hex 32` 產生，存進密碼管理器。
   - `META_ACCESS_TOKEN`：Meta system user token。不要貼進聊天、issue 或截圖。
3. 其他變數維持預設，按部署。Page 和 IG 的 ID 這時還不用填，畫面上也不會問。
4. 打開 `https://<你的 worker>.workers.dev/health`。`missing` 列出還缺的設定，`next_step` 告訴你下一步做什麼。
5. 要找 Page 和 IG 的 ID：先把 `MCP_API_KEY_ROLE` 暫時設成 `admin`，再用 MCP client 呼叫 `meta_discover_assets`。把結果裡的 `facebook_page_id`、`instagram_user_id` 加成 Worker 變數 `FACEBOOK_PAGE_ID`、`INSTAGRAM_USER_ID`，然後把 `MCP_API_KEY_ROLE` 改回 `viewer`。加變數有兩種做法，擇一：
   - Cloudflare 後台：Worker → Settings → Variables and Secrets → Add，類型選 Text。`wrangler.toml` 設了 `keep_vars = true`，之後 push 自動部署不會清掉這些值。
   - 交給 agent：在 Cloudflare 幫你建的 repo 副本裡，把兩個 ID 加進 `wrangler.toml` 的 `[vars]` 再 push，會自動重新部署。ID 不是密鑰，可以進 repo。
6. `/health` 顯示 `"ready": true` 就完成了。Claude Code 連線方式見下面的「Claude Code 連線」。

寫入（發文、回留言）預設關閉。要開的話設 `ALLOW_WRITES=true`、`MCP_API_KEY_ROLE=editor`，而且每次呼叫都要帶 `confirm: true`。

想用指令列自己部署、比對數字，或一個人管好幾個商家，見 [`docs/tutorial.md`](docs/tutorial.md)。

員工共用同一個 Worker 時，再啟用 Cloudflare Access 與 app 層 RBAC，見 `docs/employee-access.md`。

> 部署按鈕只對公開 repo 有效。這個 repo 目前是私有的開發版，公開版會另開乾淨的 repo（見 `docs/public-release-checklist.md`）。

## 架構

```text
Claude Code
  -> HTTPS POST /mcp  (Authorization: Bearer MCP_API_KEY)
Cloudflare Worker: meta-business-mcp
  -> Meta Graph API    (META_ACCESS_TOKEN secret)
Your Facebook Page + Instagram professional account
```

重要：Meta 沒有一般意義的「API Key」。需要的是一組：

1. Meta App（App ID / App Secret）
2. 自己的 Business portfolio 底下的 system user
3. System user 對 Page、Instagram、App 的資產指派
4. System user access token（放 Cloudflare Worker secret）
5. Worker 自己的 MCP bearer key（Claude Code 連 Worker 時使用）

初版只做 read-only insights，不發文、不回訊息、不改權限。

## MCP tools

所有能力都定義在 `src/actions/`，`src/actions/index.ts` 的 registry 是唯一來源：MCP tool、角色權限、寫入開關、輸入輸出驗證都由它推出來。新增能力只要寫一個 `defineAction` 並加進 registry。

| Tool | kind | 最低角色 |
| --- | --- | --- |
| `meta_health` | admin | admin |
| `meta_discover_assets` | admin | admin |
| `meta_webhook_recent` | admin | admin |
| `meta_business_overview` | read | viewer |
| `instagram_profile` | read | viewer |
| `instagram_account_insights` | read | viewer |
| `instagram_media_list` | read | viewer |
| `instagram_media_insights` | read | viewer |
| `instagram_comments_list` | read | viewer |
| `facebook_page_profile` | read | viewer |
| `facebook_page_insights` | read | viewer |
| `facebook_page_posts` | read | viewer |
| `facebook_comments_list` | read | viewer |
| `instagram_conversation_messages` | read | editor |
| `facebook_page_post` | write | editor |
| `instagram_publish` | write | editor |
| `instagram_carousel_publish` | write | editor |
| `instagram_media_delete` | write | editor |
| `facebook_comment_reply` | write | editor |
| `instagram_comment_reply` | write | editor |
| `facebook_comment_hide` | write | editor |
| `instagram_comment_hide` | write | editor |
| `instagram_message_send` | write | editor |

- `tools/list` 只列出呼叫者角色能用的 tool。
- 寫入 tool 要 `ALLOW_WRITES=true` 且輸入 `confirm: true` 才會執行，成功後寫 D1 `audit_log`（含 actor）。
- `instagram_publish`：單張圖片、限動（`as_story`）、Reels（`video_url`，會等 Meta 轉檔完成才發布）。`facebook_page_post` 可用 `published: false` 先存成未發佈。
- 私訊：`instagram_conversation_messages` 用傳訊者的 IGSID 讀單一對話，雖然是讀取但要 editor 以上；`instagram_message_send` 只回傳 ID，審計不記訊息內文。列出全部對話要 Meta 進階使用權，沒有提供。
- 回覆、隱藏留言後都會讀回確認；IG 被隱藏的留言不會出現在留言列表。
- Insights 的 `since`／`until` 是 `REPORT_TIMEZONE` 裡的整天、含頭含尾；結果的 `query` 會記下 metric、period、timezone、送出的 epoch 與 `retrieved_at`，方便和官方數字對口徑。

## 選用功能

- **給小編 agent 一把只能做內容的 key**：設 `SERVICE_API_KEY`＋`SERVICE_API_KEY_ROLE=editor`＋`SERVICE_API_KEY_TOOLS=@content`，它只看得到讀取、發文、留言回覆／隱藏，沒有刪除、私訊、管理工具。沒設 `SERVICE_API_KEY_TOOLS` 時這把 key 什麼都不能用。見 [`docs/agent-connect.md`](docs/agent-connect.md)。
- **給其他程式用的 JSON 入口**：`POST /api/actions/<tool 名稱>`，body 是該 tool 的輸入（JSON），回 `{ "ok": true, "data": ... }`；失敗回 `{ "ok": false, "code": ... }` 並帶對應狀態碼（403 權限或寫入關閉、400 輸入錯、404 沒這個 tool、502 Meta 回錯）。驗證、角色、`SERVICE_API_KEY_TOOLS`／`SERVICE_KEY_<NAME>_TOOLS` 白名單、`ALLOW_WRITES`／`confirm` 都和 `/mcp` 相同，適合另一個 Worker 或排程直接呼叫，不用實作 MCP 協定。
- **再多給其他程式各一把 key**：設 `SERVICE_KEY_<NAME>`（secret）＋`SERVICE_KEY_<NAME>_ROLE`＋`SERVICE_KEY_<NAME>_TOOLS`，每把各自角色與白名單、可單獨撤銷，見 [`docs/agent-connect.md`](docs/agent-connect.md#多把-service-key每個程式一把)。
- **token 分權**：讀取用 `META_ACCESS_TOKEN`，發文與私訊可以另給 `META_CONTENT_TOKEN`、`META_INBOX_TOKEN` 兩把權限較小的 token；沒設就沿用 `META_ACCESS_TOKEN`。各把要勾哪些權限、怎麼輪替見 [`docs/token-profiles.md`](docs/token-profiles.md)。
- **隱私權政策與資料刪除說明**：部署後 `https://<你的 worker>/privacy` 與 `/data-deletion` 就是公開頁面，Meta App 切 Live 或申請進階使用權時，把這兩個網址填進 App 設定的「隱私政策網址」與「資料刪除說明網址」。設 `PRIVACY_CONTACT`（email 或連結）會顯示在頁面上；沒設就請讀者私訊粉專。
- **接收私訊通知（webhook）**：設 `META_APP_SECRET` 與 `META_WEBHOOK_VERIFY_TOKEN` 兩個 secret 後，`/webhooks/meta` 才會啟用；只記錄傳訊者 ID 與時間，不存訊息內容。dev mode 下只有連到 App 角色 FB 的 IG 帳號傳的訊息會送來；一般顧客要申請 `instagram_manage_messages` 進階使用權。

## 本地測試

```sh
npm test
```

## 設定 Cloudflare secrets

先登入 Cloudflare。`FACEBOOK_PAGE_ID`、`INSTAGRAM_USER_ID` 可以加進 `wrangler.toml` 的 `[vars]`，或部署後在後台設成 Worker 變數（IG 要用 Graph API 回傳的 professional account ID）。

```sh
npx wrangler login
npx wrangler secret put MCP_API_KEY
npx wrangler secret put META_ACCESS_TOKEN
npm run deploy
```

不要把 `META_ACCESS_TOKEN`、App Secret 或 MCP key 寫進 repo、聊天訊息或 `.mcp.json` 明文。Claude Code 端用環境變數展開 header。

## Claude Code 連線

部署後會得到類似：

```text
https://meta-business-mcp.<your-subdomain>.workers.dev/mcp
```

在本機設定環境變數後加入：

```sh
export META_BUSINESS_MCP_API_KEY='...'
claude mcp add --transport http meta-business https://meta-business-mcp.<your-subdomain>.workers.dev/mcp \
  --header "Authorization: Bearer ${META_BUSINESS_MCP_API_KEY}"
claude mcp list
```

## 與官方連接器數字比對

`scripts/official-snapshot-2026-12-12.json` 保存 2026-12-12 由 Muse 官方 Instagram/Facebook/Threads 連接器與 Business Suite UI 查到的基準數字。

Worker 部署且 Meta token 可用後，先用 MCP 呼叫 `meta_business_overview`，把 structuredContent 存成 `overview.json`，再跑：

```sh
node scripts/compare-overview.mjs scripts/official-snapshot-2026-12-12.json overview.json
```

比對原則：

- Followers/media count 應接近或相同；若時間差內有人追蹤/退追，會有小差異。
- Insights 必須同 metric、同期間、同 timezone、同 retrieval time 才能嚴格比對。
- Business Suite UI 的 Views/Viewers/Content interactions 與 Graph API metric 名稱不一定一對一；不要把不同定義的數字硬湊。
- Meta insights 可能延遲或回補，舊期間數字之後可能被 restate。

## Meta App / token 權限

完整步驟見 `skills/meta-app-setup/SKILL.md`。建議權限先最小化 read-only：

- `pages_show_list`
- `pages_read_engagement`
- `read_insights`
- `instagram_basic`
- `instagram_manage_insights`
- 視資產歸屬需要 `business_management`

若之後要發文、回留言、回私訊，再另外加 content publish / comments / messages 權限，並評估 App Review、Business Verification 與訊息工具存取開關。不要一開始就申請完整管理權限。

## 安全

- Worker `/mcp` 必須帶 bearer key；沒有 `MCP_API_KEY` 時回 503。這把 key 的角色由 `MCP_API_KEY_ROLE` 決定，沒設或打錯都是 `viewer`。
- Meta token 只放在 `Authorization` header 送給 Graph，不放 URL，錯誤訊息裡也會遮掉。Facebook Page 的讀寫會先用 system user token 換成 Page token（存在 Worker 記憶體），IG 直接用 system user token。
- 開啟 Cloudflare Access 時，員工用 Access 登入；agent 或 connector 可另外用 `SERVICE_API_KEY`（角色 `SERVICE_API_KEY_ROLE`，預設 viewer），audit 會記成 `service:<SERVICE_API_KEY_LABEL>`。Access 前面還要設 Service Token 與 Service Auth policy，見 `docs/employee-access.md`。
- Meta token 只放 Worker secret。
- 寫入工具預設關閉（`ALLOW_WRITES=false`），並且都要 `confirm: true`。
- Token 若外洩，立即在 Business Settings 撤銷 system user token 並輪替 Worker secret。
