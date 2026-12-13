# High-Level Plan

## 北極星

做一個商家可以自架的 Meta Business MCP：用自己的 Meta App、system user token 與 Cloudflare 帳號，連接自己的 Facebook Page / Instagram，讓 Claude Code、Muse 與員工 agent 都能在權限受控下讀 insights、處理內容與訊息。第一個真實案例是一家地方小店，但程式不寫死任何租戶。

## 原則

- Server + MCP first；Dashboard 後做，Astryx 只放在可選 `apps/dashboard/`。
- TypeScript strict + Zod strict；schema 是唯一來源。
- 每個能力先做 action/service，再包 MCP tool；後端是唯一正式判斷。
- TDD：unit、Graph contract mock、RBAC、parity、smoke。
- 員工用 Cloudflare Access 身分 + app-level RBAC；不共享公司 Meta token。
- 寫入預設關閉；公開內容需人工核准 exact text，並 readback + audit。
- Private repo 先開發；public 版用全新乾淨 history，不直接轉 public。

## 階段

### M0 Foundation（已完成）

- Repo、README、LICENSE、one-click Deploy to Cloudflare button
- Worker MCP 雛形、read/write tools、write guard
- CF Access RBAC、parity tests、官方 snapshot 比對方法
- 清理真實 fixture / snapshot，private repo 開發

### M1 Read-only Parity（現在）

目標：證明自架 MCP 讀到的 Page / IG 資料與 Muse 內建連接器一致。

- 新建專用 Meta App 與 employee system user
- 只指派 Page + IG，唯讀 scopes 先行
- 部署 Worker，secrets 只放 Cloudflare / 本機 `.dev.vars`
- 驗證 profile、posts/media、account/media insights、business overview
- 產出 parity diff，分類 definition diff / Meta delay / permission / bug

完成定義：issue #1 acceptance criteria 全過，PR 附 test output 與 parity summary。

### M2 Content Operations

目標：員工 agent 能安全處理日常內容。

- Comments list / reply / hide
- FB draft / schedule / media post
- IG carousel / reel / story publish
- 寫入 approval、readback、D1 audit log
- viewer/editor/admin 權限矩陣完整測試

完成定義：所有寫入都有 confirm、RBAC、audit、readback；沒有 exact text 核准不公開。

### M3 Inbox + Webhooks

目標：把 Page inbox 與 IG DM 納入同一套 MCP。

- Page conversations/messages
- IG DM conversations/messages
- Webhook 新留言/訊息事件進 D1
- 回覆草稿與人工核准流程
- 訊息 scopes 與 token 獨立管理

完成定義：新訊息可被 agent 發現、草擬、核准、回覆、稽核。

### M4 Ads Read-only

目標：先看懂廣告，不碰付款與投放寫入。

- Ad account inventory
- Campaign / ad set / ad list
- Spend、impressions、clicks、conversions insights
- 與 Meta Ads 連接器數字比對

完成定義：廣告唯讀數字可比對；任何建立/修改廣告都另開里程碑與核准流程。

### M5 Optional Dashboard

目標：給員工看的輕量後台，不取代 MCP。

- `apps/dashboard/` React + Astryx
- CF Access 保護
- Insights、comments、inbox、audit log
- 所有判斷仍呼叫 Worker action/API，不在前端重寫權限或 metric 邏輯

完成定義：Dashboard 可選安裝；不裝也不影響 MCP 與 one-click deploy。

### M6 Clean Public OSS

目標：公開給其他商家自架。

- 全新乾淨 history public repo
- 移除真實 ID、snapshot、案例私密細節
- README、教學、權限清單、故障排查、安全檢查清單
- Deploy button、範例 env、issue templates、contributing
- Release notes 與版本策略

完成定義：陌生商家能照教學在自己的 Cloudflare 部署，連自己的 Page/IG，並理解 token 與權限風險。

## 決策門

每個里程碑開始前確認：

1. 需要哪些 Meta scopes？是否能唯讀先行？
2. 哪些 role 能用？viewer/editor/admin 邊界是什麼？
3. 官方連接器基準是什麼？metric 口徑與時間窗如何對齊？
4. 失敗時如何 rollback / revoke token / 關閉 writes？
5. 是否需要 repo 擁有者本人登入、批准或輸入 secret？
