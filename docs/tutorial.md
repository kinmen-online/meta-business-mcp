# 教學：用自己的 Meta App 和 Cloudflare 架一個 Meta Business MCP

這份教學給想用指令列自己部署、或想了解架構的人。只想按按鈕部署的話，看 README 的「One-click deploy」就好。

範例商家叫「範例小店」，粉專和 IG 都是虛構的。請換成你自己的。

## 架構

```text
Claude Code／Muse／員工的 agent
        |
        | HTTPS + MCP API key（或 Cloudflare Access）
        v
Cloudflare Worker（這個專案）
        |
        | Meta system user token（Worker secret）
        v
Meta Graph API
        |
        +-- Facebook 粉專：範例小店
        +-- Instagram：@example.shop
```

## Meta 沒有一把萬用 API key

你需要四樣東西：

1. Meta App
2. Business portfolio（商家組合），粉專和 IG 要放在裡面
3. System user：專門給這個 MCP 用的員工身分，只指派需要的粉專和 IG
4. System user token：Worker 呼叫 Graph API 時用

Worker 另外還有一把 `MCP_API_KEY`，是給 AI client 連 Worker 用的，跟 Meta token 是兩回事。

第 1～4 步的詳細操作見 [`skills/meta-app-setup/SKILL.md`](../skills/meta-app-setup/SKILL.md)。可以自己照著做，也可以交給 agent 帶你做。

## 安全原則

- Meta token 在 Meta 後台產生時，由你本人複製，直接貼進 Cloudflare secret 或本機 `.dev.vars`。
- 不要把 token 貼到聊天、截圖、文件、Git repo 或前端 JavaScript。
- 先只申請唯讀權限。發文、回留言之後再另外申請，並開 `ALLOW_WRITES=true`。
- 正式使用時，MCP 和 Dashboard 建議各用一個 system user，方便分開撤銷。

## 步驟 1：本機準備

```sh
git clone <你的 repo>
cd meta-business-mcp
npm ci
npm run check
cp .dev.vars.example .dev.vars   # 填入 MCP_API_KEY 與 META_ACCESS_TOKEN
npm run db:migrate:local
npm run dev
```

打開 `http://localhost:8787/health`，`missing` 會列出還缺的設定。

## 步驟 2：部署到 Cloudflare

```sh
npx wrangler login
npx wrangler secret put MCP_API_KEY
npx wrangler secret put META_ACCESS_TOKEN
npm run deploy                              # 先跑 D1 migration 再部署
```

`wrangler.toml` 的 D1 沒有寫 `database_id`，第一次部署時 Cloudflare 會自動建立資料庫，Deploy 按鈕也一樣。

部署完打開 `https://meta-business-mcp.<你的子網域>.workers.dev/health`。

## 步驟 3：找 Page ID 和 IG user ID

1. 把 Worker 變數 `MCP_API_KEY_ROLE` 暫時設成 `admin`。
2. 用 MCP client 呼叫 `meta_discover_assets`。
3. 把 `facebook_page_id`、`instagram_user_id` 填進 Worker 變數。
4. 把 `MCP_API_KEY_ROLE` 改回 `viewer`。
5. `/health` 顯示 `"ready": true` 就完成了。

IG user ID 一定要用 Graph API 回傳的值。Business 設定畫面上顯示的 ID 不一定是同一個。

## 步驟 4：Claude Code 連線

```sh
export META_BUSINESS_MCP_API_KEY='...'
claude mcp add --transport http meta-business https://meta-business-mcp.<你的子網域>.workers.dev/mcp \
  --header "Authorization: Bearer ${META_BUSINESS_MCP_API_KEY}"
claude mcp list
```

## 步驟 5：跟官方連接器比對數字

用 MCP 呼叫 `meta_business_overview`，把結果存成 `overview.json`；官方連接器的數字照 `scripts/official-snapshot.example.json` 的格式存一份（這個檔案已在 `.gitignore`，不會被提交）。然後執行：

```sh
node scripts/compare-overview.mjs scripts/official-snapshot.<日期>.json overview.json
```

比對時要注意：

- 追蹤數會隨時間變動。
- Insights 要比同一個 metric、同一段期間、同一個時區。這個專案的 `REPORT_TIMEZONE` 決定一天從幾點開始算。
- Business Suite 畫面上的名稱跟 Graph API 的 metric 名稱不一定一對一。
- Meta 可能延遲或回補 insights，同一天抓兩次數字可能不同。

## 步驟 6：員工共用

多人共用同一個 Worker 時，用 Cloudflare Access 加上 app 層的角色控管，見 [`employee-access.md`](employee-access.md)。員工不會拿到 Meta token。

## 同一個人管好幾個商家

每次部署都是一個獨立的 Worker，有自己的 token、ID、網址和 D1，彼此不相通。要接第二個商家時：

1. 部署第二個 Worker，換一個名字，例如 `meta-business-mcp-shop2`。
2. 同一個 Meta App 可以沿用，但 system user 屬於某一個商家組合，所以要在第二個商家組合裡另外建 system user，並指派那邊的粉專和 IG。
3. 用那個 system user 產生新的 token，貼進第二個 Worker。

一個商家用一把 token，撤銷其中一把不會影響其他商家。

## 之後可以延伸成 Dashboard

同一把唯讀 token 可以做 Dashboard，前提是：

- Dashboard 透過 Worker 後端呼叫 Graph API，前端拿不到 token。
- 有登入保護，或只在內部使用。
- 處理 rate limit、快取和錯誤狀態。

第一版建議只放：IG／FB 追蹤數、近 7／30 天的 views、reach、互動，最近貼文的表現，以及資料更新時間和 metric 定義。
