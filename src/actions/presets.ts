// 給「小編 agent」的 service key 用：讀取全部＋發文、回覆、隱藏留言。
// 刻意不含刪除（不可逆，留給人）、私訊與 webhook（個資）、admin 工具。
// 新增讀取工具時要加進來，test/agent-allowlist.test.ts 會擋漏加。
export const CONTENT_TOOLS: readonly string[] = [
  "meta_business_overview",
  "facebook_page_profile",
  "facebook_page_posts",
  "facebook_page_insights",
  "facebook_comments_list",
  "instagram_profile",
  "instagram_media_list",
  "instagram_media_insights",
  "instagram_account_insights",
  "instagram_comments_list",
  "facebook_page_post",
  "instagram_publish",
  "instagram_carousel_publish",
  "facebook_comment_reply",
  "instagram_comment_reply",
  "facebook_comment_hide",
  "instagram_comment_hide",
];
