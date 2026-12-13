# Meta token 分權（#15）

一把權限全開的 system user token 方便開發，但正式站不該一直用它。Worker 支援三類 token：

| 環境變數 | 給哪些工具用 | 沒設時 |
|---|---|---|
| `META_ACCESS_TOKEN`（必填） | 所有讀取、`meta_discover_assets`、`meta_webhook_recent` | Worker 不能用，`/health` 會說缺它 |
| `META_CONTENT_TOKEN`（選填） | 發文、IG 發布、留言回覆／隱藏、IG 刪除 | 沿用 `META_ACCESS_TOKEN` |
| `META_INBOX_TOKEN`（選填） | `instagram_conversation_messages`、`instagram_message_send` | 沿用 `META_ACCESS_TOKEN` |

一鍵部署只要填 `META_ACCESS_TOKEN` 就能用；要分權時再加另外兩把。`/health` 的 `configured.meta_content_token`、`meta_inbox_token` 會顯示有沒有設，不顯示值。

## 每把要勾的權限

> 這份清單依 Meta 文件與目前工具用到的 API 整理，**還沒有用分好的三把 token 實測過**。第一次分權後，逐把跑下面的「驗證」，缺權限就補進來並更新這裡。

**讀取（`META_ACCESS_TOKEN`）**
`business_management`、`pages_show_list`、`pages_read_engagement`、`pages_read_user_content`、`read_insights`、`instagram_basic`、`instagram_manage_insights`、`instagram_manage_comments`（列 IG 留言要用）

**發文（`META_CONTENT_TOKEN`）**
`pages_show_list`、`pages_read_engagement`、`pages_manage_posts`、`pages_manage_engagement`、`instagram_basic`、`instagram_content_publish`、`instagram_manage_comments`、`instagram_manage_contents`（`instagram_media_delete` 要用）

第一次分權時要特別驗：FB 留言回覆、隱藏後的讀回是否還需要 `pages_read_user_content`；需要就加進這一組。

**私訊（`META_INBOX_TOKEN`）**
`pages_show_list`、`pages_manage_metadata`、`pages_messaging`、`instagram_basic`、`instagram_manage_messages`

**都不要勾**（目前沒有工具用到）：`catalog_management`、`instagram_shopping_tag_products`、`branded_content_*`、`instagram_branded_content_*`、`facebook_branded_content_ads_brand`、`page_events`、`pages_utility_messaging`、`paid_marketing_messages`。

## 產生與設定

1. Business Settings → 系統用戶 → 選同一個 system user（或另建一個）→ 產生權杖 → 選你的 App → 勾上面其中一組。每組產生一次。
2. 存進密碼管理器，不貼到聊天、不進 repo。
3. `wrangler secret put META_CONTENT_TOKEN`（或 `META_INBOX_TOKEN`），貼上。
4. 驗證：
   - `/health` 的 `configured` 對應欄位變 `true`。
   - 讀取 key 叫 `facebook_page_posts`、`instagram_media_list` 成功。
   - 發文：用 `published: false` 發一則未發佈貼文，成功後刪掉。
   - 私訊：webhook 收到測試者訊息後，`instagram_conversation_messages` 讀得到。
   - 在 Access Token Debugger 看每把的權限，和上面清單一致。

## 輪替與撤銷

- 換新 token：產生新的 → `wrangler secret put` 蓋掉 → 跑上面的驗證 → 確認新的能用後，到系統用戶頁撤銷舊的。
- 懷疑外洩：先在系統用戶頁撤銷那一把，Worker 對應的工具會立刻失敗（讀取失敗＝`META_ACCESS_TOKEN`），再產生新的補上。
- 只撤銷發文或私訊那把時，可以先 `wrangler secret delete META_CONTENT_TOKEN`，工具會退回用 `META_ACCESS_TOKEN`；如果 `META_ACCESS_TOKEN` 是唯讀權限，寫入就會被 Meta 拒絕，等於暫時關掉寫入。
