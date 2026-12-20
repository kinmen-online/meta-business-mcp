# 讓「小編 agent」把這個 MCP 當工具用

規格見 issue #23。這份文件說明怎麼給一個內容小編 agent（例如 Claude、Muse 或其他能接 MCP 的 agent）一把只能做內容工作的 key。

## 這把 key 能做什麼

用 `SERVICE_API_KEY_TOOLS=@content` 時，小編 agent 只看得到、也只叫得動下面這些 tool（定義在 `src/actions/presets.ts`）：

| 類別 | tool |
| --- | --- |
| 讀取 | `meta_business_overview`、`facebook_page_profile`、`facebook_page_posts`、`facebook_page_insights`、`facebook_comments_list`、`instagram_profile`、`instagram_media_list`、`instagram_media_insights`、`instagram_account_insights`、`instagram_comments_list` |
| 發文 | `facebook_page_post`（可 `published=false` 先存成未發佈）、`instagram_publish`（單張、限動 `as_story`、Reels `video_url`）、`instagram_carousel_publish` |
| 留言 | `facebook_comment_reply`、`instagram_comment_reply`、`facebook_comment_hide`、`instagram_comment_hide` |

刻意不給：

- `instagram_media_delete`：刪除不能復原，留給人做。
- 私訊與 webhook（`meta_webhook_recent`、之後的對話讀取／回覆）：涉及顧客個資。
- admin 工具（`meta_discover_assets`、`meta_health`）。

白名單只會再縮小範圍，不會讓角色多出權限：key 的角色是 viewer 時，就算白名單列了發文工具也不能發。

**預設拒絕**：`SERVICE_API_KEY_TOOLS` 沒設或空白，這把 service key 一個 tool 都不能用。忘了設不會變成全開。

## 設定（部署的人做）

1. 產生一把新的 key，存進密碼管理工具（例如 1Password），不要貼在對話或文件裡：

   ```sh
   openssl rand -hex 32
   ```

2. 寫進 Worker secret 與設定：

   ```sh
   printf %s "$KEY" | npx wrangler secret put SERVICE_API_KEY
   npx wrangler deploy \
     --var SERVICE_API_KEY_ROLE:editor \
     --var SERVICE_API_KEY_LABEL:content-agent \
     --var SERVICE_API_KEY_TOOLS:@content \
     --var ALLOW_WRITES:true
   ```

   `wrangler deploy --var` 會覆蓋 dashboard 上的同名設定；`wrangler.toml` 有 `keep_vars = true`，其他在 dashboard 設的變數（粉專、IG ID）會保留。

3. 共用的 `MCP_API_KEY` 維持 `MCP_API_KEY_ROLE=viewer`。寫入只開給這把小編 key。

## 小編 agent 怎麼接

MCP 端點：`https://<你的 worker>.workers.dev/mcp`，標頭 `Authorization: Bearer <小編 key>`。

例如 Claude Code：

```sh
claude mcp add --transport http meta-business https://<你的 worker>.workers.dev/mcp \
  --header "Authorization: Bearer $CONTENT_AGENT_KEY"
```

接好後先叫 `tools/list`，應該只看到上表的 tool。

## 人工核可流程（寫入一定要走）

每個寫入 tool 都要 `confirm: true` 才會執行。`confirm` 不是讓 agent 自己按的開關，而是「人已經核可這份確切內容」的紀錄：

1. agent 先產出草稿：文字全文、圖片／影片網址、發在哪個帳號、要不要先存成未發佈。
2. 給負責的人看，等對方明確說「發」。
3. 內容一字不改，才用 `confirm: true` 呼叫。改了任何一個字，就回到第 1 步。

每次寫入都會記在 D1 的 `audit_log`，`actor` 是 `service:<label>`，可以查是哪把 key 做的。

建議 agent 的系統提示寫進這幾條：

- 不要在沒有人明確核可確切內容前呼叫任何寫入 tool。
- FB 不確定時先用 `published: false` 存成未發佈，讓人到粉專後台看過再公開。
- IG 沒有「只有自己看得到」，發出去就公開；發錯了請人處理刪除。
- 隱藏留言後，那則留言不會出現在 IG 留言列表；要確認狀態看 tool 的回傳值。

## 出事時怎麼停

- 全部寫入立刻關掉：重新部署時帶 `--var ALLOW_WRITES:false`。
- 只停這個 agent：換掉或刪掉 `SERVICE_API_KEY`（`wrangler secret put` 新值或 `wrangler secret delete SERVICE_API_KEY`），舊 key 立刻失效。
- 查它做過什麼：`audit_log` 依 `actor` 篩選。

## 已知限制

- Meta token 目前權限比小編需要的寬。工具白名單是在 MCP 這一層擋，不是最小權限 token；對更多人開放前要完成 #15（拆成唯讀、內容、私訊三種 token）。
- FB 隱藏留言只能隱藏別人的留言，粉專自己的留言 Meta 會拒絕。

## 多把 service key（每個程式一把）

`SERVICE_API_KEY` 只有一把。要再給另一個程式（例如營運後台 Worker）一把各自管理的 key，用具名的寫法：

| 設定 | 類型 | 說明 |
|---|---|---|
| `SERVICE_KEY_<NAME>` | secret | key 本身。`NAME` 只能大寫英數、不含底線，例如 `BACKOFFICE` |
| `SERVICE_KEY_<NAME>_ROLE` | 變數 | `viewer`／`editor`／`admin`，沒設＝`viewer` |
| `SERVICE_KEY_<NAME>_TOOLS` | 變數 | 能用的 tool，逗號分隔，可用 `@content`；沒設＝一個都不能用 |

audit 記成 `service:<name 小寫>`。撤銷就刪掉那個 secret，其他 key 不受影響。

例：營運後台只讀成效、貼文、留言：

```sh
printf %s "$KEY" | npx wrangler secret put SERVICE_KEY_BACKOFFICE
# 變數在 dashboard 加，或寫進 wrangler.toml 的 [vars]：
# SERVICE_KEY_BACKOFFICE_TOOLS = "facebook_page_insights,facebook_page_posts,facebook_comments_list,instagram_account_insights,instagram_media_list,instagram_media_insights,instagram_comments_list"
```

程式呼叫不必走 MCP，可以用 `POST /api/actions/<tool>`（普通 JSON，同一套權限）。
