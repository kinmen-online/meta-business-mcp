# 合作方式與內建連接器 Parity 計畫

## 目標

把自架 OSS MCP 做成接近 Muse 內建 Facebook / Instagram / Meta Business 連接器的商家版能力，但範圍聚焦在「商家自有資產」：Facebook Page、Instagram professional account、Business portfolio、廣告帳戶與訊息。個人朋友、個人 timeline、Marketplace、一般社團瀏覽不屬於商家 MCP 第一目標。

## 分工

### 使用者負責

- 決定產品範圍、權限模型與哪些寫入要開放。
- 用自己的身分登入 Meta / Cloudflare，處理需要本人確認的註冊、條款、商家驗證與部署授權。
- 產生 Meta token 後，直接貼到 Cloudflare Worker secret 或密碼管理器；不經聊天傳遞。
- 確認公開貼文、留言回覆、私訊回覆的實際文字。
- 提供員工 email 與 role，決定誰是 admin / editor / viewer。

### 小茉負責

- 盤點內建連接器能力，建立 parity matrix。
- 用 TDD 寫 TypeScript / Zod strict / Cloudflare Worker / MCP tools。
- 先驗證 Graph API endpoint，再包成 MCP tool 與 Dashboard API。
- 產生官方連接器基準 snapshot，寫比對 script，逐項標記 pass / diff / unavailable / not-applicable。
- 記錄教學、權限清單、錯誤排查與安全注意事項，敏感值遮罩。
- 每個里程碑 commit，保留可回溯版本。

## 一一比對方法

1. **同一時間窗**：官方連接器與自架 MCP 在接近同一時間讀取，避免粉絲數與 insights 自然變動造成假差異。
2. **同一口徑**：metric name、period、timezone、since/until、content type 必須一致；不一致時標記為 definition diff，不算程式錯誤。
3. **Golden snapshot**：把官方連接器結果存成 JSON fixture；自架 MCP 回傳 structuredContent 後用 script diff。
4. **容忍範圍**：followers / media count 允許小幅即時變動；insights 允許 Meta 延遲或重述，但要記錄 retrieval time。
5. **寫入驗證**：先 dry-run / draft / scheduled，再用明確核准的測試文驗證 publish、reply、hide、delete；每次寫入後 readback。
6. **權限驗證**：viewer / editor / admin 各測一次，確認 CF Access email role 與 tool guard 生效。

## Parity Matrix

| 能力 | 內建連接器 | 自架 MCP 現況 | 下一步 |
| --- | --- | --- | --- |
| Business portfolio / Page / IG inventory | Meta Business Manager 可列出 consented portfolios、Pages、IG | 已有 overview 雛形，需 token 驗證 | 用 system user 讀 assigned assets，補 inventory tool |
| Facebook Page profile | 可讀 Page info、followers、links | `facebook_page_profile` 已用真 token 跑通 | 官方 Facebook connector 連上後補對照 |
| Facebook Page posts list | 可讀 posts、drafts、scheduled、stories/reels | `facebook_page_posts` 已寫 | 補 pagination、draft/scheduled 分類 |
| Facebook Page insights | 可讀 Page insights 與 post insights | `facebook_page_insights` 已寫 | 對齊 metric 名稱與 period，補 post-level insights |
| Facebook Page publish | 可發 text/media/Reel/Story、draft、schedule | `facebook_page_post` 已寫 text/link | 補 photo/video upload、draft、schedule、readback |
| Facebook comments read/reply/hide/delete | Page comments 可回覆、隱藏、刪除 | `facebook_comment_reply` 已寫 | 補 comments list、hide/delete、moderation queue |
| Instagram profile | 可讀 profile、followers、bio、links | `instagram_profile` 已對照一致（2026-12-13） | — |
| Instagram media list | 可讀 posts/reels/stories、comments、likers | `instagram_media_list` 已寫 | 補 comments/likers、story、pagination |
| Instagram account insights | 可讀 account overview、demographics、active times | views／accounts_engaged／interactions／follows 已對照一致；reach、profile_links_taps 為定義差異 | 補 viewers、bio_link_taps、demographics |
| Instagram media insights | 可讀單篇 post/reel/story insights | `instagram_media_insights` 已寫 | 用同一 media_id 比對 views/likes/comments/shares/saves |
| Instagram publish | 可發 feed、carousel、reel、story，排程 | `instagram_publish` 已寫 single image/video URL | 補 carousel、story、resumable upload、schedule 限制說明 |
| Instagram comments reply/hide | 可回覆與隱藏留言 | `instagram_comment_reply` 已寫 | 補 comments list、hide/unhide |
| Instagram bio/profile edit | 可改 bio、links、profile picture 等 | 未做 | 評估 Graph API 可行範圍，先做 bio read/compare |
| Instagram DM | 內建 Instagram Messages 可讀寫私訊 | 未做 | 研究 Messenger Platform / IG messaging scopes，獨立 write token |
| Facebook Page inbox | Business Suite inbox 可處理訊息 | 未做 | 研究 Page conversations/messages API 與 webhook |
| Ads accounts/campaigns/insights | Meta Ads 連接器可讀帳戶、campaign、spend、trend | 未做 | 先 read-only ads inventory/insights，不碰付款 |
| Ads create/edit | 可建立 paused campaign、受眾、catalog、pixel rules | 未做 | 後期獨立模組，預設 paused、需人工核准 |
| Webhooks | 內建連接器偏即時查詢 | 未做 | Worker webhook endpoint + D1 event log，處理 comments/messages |
| Dashboard | 內建連接器無自架 dashboard | 未做 | 同 Worker 提供受 CF Access 保護的 dashboard API/UI |
| Employee access | 內建連接器吃個人帳號 consent | CF Access + RBAC 已寫第一版 | 補 D1 audit actor、role 管理 UI/CLI |
| Personal profile/friends/groups/marketplace | Facebook 連接器可做 | 不做 | 商家 OSS 範圍外，避免權限與隱私膨脹 |

## 里程碑

### M1 Read-only parity

- Meta App + system user token 到位
- IG profile / media / insights 與官方 snapshot 比對
- FB Page profile / posts / insights 與官方 snapshot 比對
- 產出 diff report，修正 metric mapping

### M2 Content operations parity

- FB/IG comments list、reply、hide
- FB draft/schedule/media post
- IG carousel/reel/story publish
- 寫入 readback 與 audit log

### M3 Inbox parity

- Page conversations/messages
- IG DM conversations/messages
- Webhook 新訊息/留言事件
- 回覆草稿與人工核准流程

### M4 Ads read-only parity

- Ad account inventory、campaign/ad set/ad list
- Spend、impressions、clicks、conversions insights
- 與 Meta Ads 連接器數字比對

### M5 Dashboard + OSS release

- CF Access dashboard
- 一鍵部署教學、範例 `.dev.vars`、安全檢查清單
- GitHub README、LICENSE、contributing、issue templates
