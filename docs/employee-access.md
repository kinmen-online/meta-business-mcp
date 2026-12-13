# 員工連線模型

## 目標

商家自架一個 Worker MCP，只連自己的 Facebook Page 與 Instagram。員工可以連同一個 MCP endpoint，但權限要能分級、稽核與撤銷。

## 推薦模型：公司 token + 員工各自 MCP key

```text
員工 Claude Code
  -> 員工自己的 MCP API key（read / write role）
Cloudflare Worker
  -> 公司 system user token（只指派自家 Page / IG）
Meta Graph API
```

特點：

- Meta 端權限吃 system user token，不吃員工個人 Meta 權限。
- 員工不需要共享 Meta token，也不需要共享商家帳號密碼。
- 每位員工一把 MCP key；離職或換職務時撤銷該 key，不影響其他人。
- Role 分級：`read` 只能查 insights；`write` 才能發文/回留言，且仍需 `confirm=true` 與 Worker `ALLOW_WRITES=true`。
- D1 audit log 記錄哪把 key、哪位員工、做了什麼寫入。
- Meta 後台人員權限仍照原本設計：員工在 Business Suite 是部分權限，顧問只看洞察，完整權限只給共同創辦人與錨點帳號。

## 不推薦第一版：每位員工自己的 Meta token

若要真的「吃員工自己的 Meta 權限」，Worker 需要每位員工各自 OAuth 登入、保存各自 token、處理過期與撤銷，並面對 App Review、隱私與 token 保管問題。這比較像多使用者產品，不是單純自架 OSS 第一版。

## 實作待辦

- D1 `api_keys` table：id、label、key_hash、role、created_at、revoked_at、last_used_at
- Worker auth：先支援單一 `MCP_API_KEY` 管理員 key；有 D1 時再查 hashed employee keys
- Tool guard：read tools 允許 read/write；write tools 只允許 write role
- Audit log 加入 actor label / key id
- 管理指令或簡單 admin endpoint 建立/撤銷員工 key；明文 key 只顯示一次

## 採用模型：Meta App 全開能力 + Cloudflare Access 身分 + App 層 RBAC

使用者決定：Meta App 先把需要的產品/權限能力開齊，員工帳號用 Cloudflare Access 綁定，Worker 在 app 層級限制每個員工能用的 MCP tools。

實作：

- Cloudflare Access 保護 Worker route，員工以 email / Google / OTP 登入。
- Worker 驗證 `Cf-Access-Jwt-Assertion`，讀取 email claim。
- `ADMIN_EMAILS` / `EDITOR_EMAILS` / `VIEWER_EMAILS` 決定 role；未知 email 無權限。
- `viewer`：只能讀 profile / insights / posts / media。
- `editor`：可讀，也可發文與回留言，但仍受 `ALLOW_WRITES` 與 `confirm=true` 控制。
- `admin`：全部 tools，包含 health/config 狀態。
- Meta token 仍是公司 system user token；員工權限由 Worker RBAC 決定，不吃員工個人 Meta 權限。

注意：Meta App 能力全開不等於 token 要一次拿最大權限。正式 token 仍建議分 read/write 兩把，或至少在 Worker policy deny-by-default、audit log 與撤銷流程完備後再擴大 scopes。

## Agent／connector 連線（Cloudflare Access 開啟時）

Cloudflare Access 擋在 Worker **前面**。沒通過 Access 的請求根本到不了 Worker，所以光設 `SERVICE_API_KEY` 不夠，agent 還要先通過 Access 那一關。

1. Zero Trust → Access controls → Service credentials → Service Tokens → **Create Service Token**，記下 Client ID 和 Client Secret（Secret 只顯示一次）。
2. 在保護這個 Worker 的 Access application 加第二條 policy：Action 選 **Service Auth**，Include 選 **Service Token**，值選剛建的 token。員工用的 Allow policy 保持不變。
3. Worker 設定 `SERVICE_API_KEY`（secret）、`SERVICE_API_KEY_ROLE`（預設 `viewer`）、`SERVICE_API_KEY_LABEL`（例如 `muse`）。
4. Agent 每個請求都帶三個 header：

   ```text
   CF-Access-Client-Id: <service token client id>
   CF-Access-Client-Secret: <service token client secret>
   Authorization: Bearer <SERVICE_API_KEY>
   ```

為什麼兩層都要：Service Token 讓請求通過 Access。它轉給 Worker 的 JWT 是 non-identity，沒有 email，Worker 不會把它當成員工，接著改用 `SERVICE_API_KEY` 決定角色，audit 記成 `service:<label>`。這樣撤銷時可以分開處理：停用 Service Token 等於切斷網路入口；輪換 `SERVICE_API_KEY` 等於改掉 Worker 裡的角色。

不建議用 **Bypass** policy 或另開不受保護的 hostname，那會讓任何拿到 `SERVICE_API_KEY` 的人都能跳過 Access。

參考：Cloudflare 文件〈Authenticate agents › Use service tokens〉與〈Service tokens〉。
