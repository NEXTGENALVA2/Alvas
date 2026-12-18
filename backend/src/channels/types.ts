import type { Channel } from "../generated/prisma/client.ts";
import type { ChannelType } from "../generated/prisma/enums.ts";

/** A customer message after a platform webhook has been normalized. Nothing past here sees platform details. */
export interface InboundMessage {
  kind: "message";
  channelType: ChannelType;
  channelExternalId: string; // page id, IG account id, WA phone number id, Telegram bot id, widget key
  externalMessageId: string;
  threadId: string; // where replies go: PSID, IG-scoped id, WA number, Telegram chat id, widget session
  sender: { externalUserId: string; name?: string; phone?: string };
  text?: string;
  /** url: a public link (Messenger, Instagram). id: the platform's media id (WhatsApp media id, Telegram file_id), fetched with the channel's token. */
  attachments?: { type: string; url?: string; id?: string; mime?: string; duration?: number }[];
  referral?: { source?: string; adId?: string; adTitle?: string; postId?: string };
  timestamp: number;
  /** Hours the platform lets the business reply freely after this message (WhatsApp, Messenger: 24). */
  replyWindowHours?: number;
}

export interface InboundComment {
  kind: "comment";
  channelType: ChannelType;
  channelExternalId: string;
  post: { externalId: string; title?: string };
  comment: { externalId: string; parentId?: string; authorId: string; authorName: string; text: string };
  timestamp: number;
}

export type InboundEvent = InboundMessage | InboundComment;

export interface SendResult {
  externalId?: string;
}

export interface ChannelAdapter {
  sendMessage(channel: Channel, threadId: string, text: string): Promise<SendResult>;
  replyToComment?(channel: Channel, commentExternalId: string, text: string): Promise<SendResult>;
  /** Private reply to the person who commented (Messenger / Instagram private replies). */
  privateReply?(channel: Channel, commentExternalId: string, text: string): Promise<SendResult>;
  hideComment?(channel: Channel, commentExternalId: string, hidden: boolean): Promise<void>;
  deleteComment?(channel: Channel, commentExternalId: string): Promise<void>;
  /** Publish a post on the page / account / channel itself (the Posts planner). */
  publishPost?(channel: Channel, post: OutboundPost): Promise<PublishResult>;
  /** A comment from the page on its own post: the "first comment" with the price or link. */
  commentOnPost?(channel: Channel, postExternalId: string, text: string): Promise<SendResult>;
}

export interface OutboundPost {
  caption: string;
  /** Public https image links. */
  mediaUrls: string[];
  link?: string | null;
  /** post (default), reel or story. */
  format?: "post" | "reel" | "story";
  /** Public https video link, for reels, TikTok and YouTube. */
  videoUrl?: string | null;
  /** Instagram collab invites (usernames). On other platforms they are mentioned in the caption. */
  collaborators?: string[];
  /** Pages and people tagged in the post. */
  mentions?: string[];
}
export interface PublishResult {
  externalId: string;
  url?: string;
}
