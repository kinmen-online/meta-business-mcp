import type { AnyAction } from "../kit";
import { facebookPageInsights, facebookPagePosts, facebookPageProfile } from "./facebook";
import { instagramAccountInsights, instagramMediaInsights, instagramMediaList, instagramProfile } from "./instagram";
import { facebookCommentHide, facebookCommentsList, instagramCommentHide, instagramCommentsList } from "./comments";
import { instagramConversationMessages, instagramMessageSend } from "./messages";
import { metaWebhookRecent } from "./webhooks";
import { metaBusinessOverview, metaDiscoverAssets, metaHealth } from "./overview";
import { facebookCommentReply, facebookPagePost, instagramCarouselPublish, instagramCommentReply, instagramMediaDelete, instagramPublish } from "./writes";

// 新能力只要加進這裡：MCP tool、RBAC、寫入開關、輸入輸出驗證都由 registry 推出來。
export const registry: readonly AnyAction[] = [
  metaWebhookRecent,
  instagramConversationMessages,
  instagramMessageSend,
  metaHealth,
  metaDiscoverAssets,
  metaBusinessOverview,
  instagramProfile,
  instagramAccountInsights,
  instagramMediaList,
  instagramMediaInsights,
  facebookPageProfile,
  facebookPageInsights,
  facebookPagePosts,
  facebookPagePost,
  instagramPublish,
  instagramCarouselPublish,
  facebookCommentReply,
  instagramCommentReply,
  facebookCommentsList,
  instagramCommentsList,
  facebookCommentHide,
  instagramCommentHide,
  instagramMediaDelete,
];
export { CONTENT_TOOLS } from "./presets";
