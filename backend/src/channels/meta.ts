import type { ChannelAdapter, InboundEvent, InboundMessage } from "./types.ts";
import { decrypt } from "../lib/crypto.ts";
import { env } from "../config/env.ts";
import { postJson } from "./http.ts";

/**
 * Facebook Messenger, Instagram and WhatsApp Cloud API all come through Meta's Graph API and one webhook format family.
 * Check current permissions and payloads in Meta's docs before going live; they change.
 */
const graph = (path: string) => `https://graph.facebook.com/${env.META_GRAPH_VERSION}/${path}`;
const token = (c: { accessTokenEnc: string | null }) => decrypt(c.accessTokenEnc!);

export const messenger: ChannelAdapter = {
  async sendMessage(channel, threadId, text) {
    const res = await postJson(graph(`me/messages?access_token=${encodeURIComponent(token(channel))}`), {
      recipient: { id: threadId },
      messaging_type: "RESPONSE",
      message: { text },
    });
    return { externalId: res.message_id };
  },
  async replyToComment(channel, commentId, text) {
    const res = await postJson(graph(`${commentId}/comments?access_token=${encodeURIComponent(token(channel))}`), { message: text });
    return { externalId: res.id };
  },
  async privateReply(channel, commentId, text) {
    const res = await postJson(graph(`me/messages?access_token=${encodeURIComponent(token(channel))}`), { recipient: { comment_id: commentId }, message: { text } });
    return { externalId: res.message_id };
  },
  async hideComment(channel, commentId, hidden) {
    await postJson(graph(`${commentId}?access_token=${encodeURIComponent(token(channel))}`), { is_hidden: hidden });
  },
  async deleteComment(channel, commentId) {
    await postJson(graph(`${commentId}?access_token=${encodeURIComponent(token(channel))}`), undefined, {}, "DELETE");
  },
  publishPost: publishFacebook,
};

/** Facebook page post: text (+ link), one photo, or several photos in one post. */
async function publishFacebook(channel: Parameters<NonNullable<ChannelAdapter["publishPost"]>>[0], post: Parameters<NonNullable<ChannelAdapter["publishPost"]>>[1]) {
  const t = encodeURIComponent(token(channel));
  const pageId = channel.externalId;
  let id: string;
  if (post.mediaUrls.length === 1) {
    const res = await postJson(graph(`${pageId}/photos?access_token=${t}`), { url: post.mediaUrls[0], caption: post.caption });
    id = res.post_id ?? res.id;
  } else if (post.mediaUrls.length > 1) {
    const media: string[] = [];
    for (const url of post.mediaUrls.slice(0, 10)) media.push((await postJson(graph(`${pageId}/photos?access_token=${t}`), { url, published: false })).id);
    id = (await postJson(graph(`${pageId}/feed?access_token=${t}`), { message: post.caption, attached_media: media.map((m) => ({ media_fbid: m })) })).id;
  } else {
    id = (await postJson(graph(`${pageId}/feed?access_token=${t}`), { message: post.caption, ...(post.link ? { link: post.link } : {}) })).id;
  }
  return { externalId: id, url: `https://www.facebook.com/${id}` };
}

/** Instagram needs at least one picture: a container is created, then published. Several pictures become a carousel. */
async function publishInstagram(channel: Parameters<NonNullable<ChannelAdapter["publishPost"]>>[0], post: Parameters<NonNullable<ChannelAdapter["publishPost"]>>[1]) {
  if (!post.mediaUrls.length) throw new Error("Instagram posts need at least one picture");
  const t = encodeURIComponent(token(channel));
  const ig = channel.externalId;
  let creation: string;
  if (post.mediaUrls.length === 1) {
    creation = (await postJson(graph(`${ig}/media?access_token=${t}`), { image_url: post.mediaUrls[0], caption: post.caption })).id;
  } else {
    const children: string[] = [];
    for (const url of post.mediaUrls.slice(0, 10)) children.push((await postJson(graph(`${ig}/media?access_token=${t}`), { image_url: url, is_carousel_item: true })).id);
    creation = (await postJson(graph(`${ig}/media?access_token=${t}`), { media_type: "CAROUSEL", children: children.join(","), caption: post.caption })).id;
  }
  const res = await postJson(graph(`${ig}/media_publish?access_token=${t}`), { creation_id: creation });
  return { externalId: res.id };
}

export const instagram: ChannelAdapter = {
  async sendMessage(channel, threadId, text) {
    const res = await postJson(graph(`me/messages?access_token=${encodeURIComponent(token(channel))}`), {
      recipient: { id: threadId },
      message: { text },
    });
    return { externalId: res.message_id };
  },
  async replyToComment(channel, commentId, text) {
    const res = await postJson(graph(`${commentId}/replies?access_token=${encodeURIComponent(token(channel))}`), { message: text });
    return { externalId: res.id };
  },
  async privateReply(channel, commentId, text) {
    const res = await postJson(graph(`me/messages?access_token=${encodeURIComponent(token(channel))}`), { recipient: { comment_id: commentId }, message: { text } });
    return { externalId: res.message_id };
  },
  async hideComment(channel, commentId, hidden) {
    await postJson(graph(`${commentId}?access_token=${encodeURIComponent(token(channel))}`), { hide: hidden });
  },
  async deleteComment(channel, commentId) {
    await postJson(graph(`${commentId}?access_token=${encodeURIComponent(token(channel))}`), undefined, {}, "DELETE");
  },
  publishPost: publishInstagram,
};

export const whatsapp: ChannelAdapter = {
  async sendMessage(channel, threadId, text) {
    const res = await postJson(
      graph(`${channel.externalId}/messages`),
      { messaging_product: "whatsapp", to: threadId, type: "text", text: { body: text } },
      { authorization: `Bearer ${token(channel)}` },
    );
    return { externalId: res.messages?.[0]?.id };
  },
};

/** Turn one Meta webhook body into normalized events. Unknown shapes are skipped. */
export function parseMetaWebhook(body: any): InboundEvent[] {
  const out: InboundEvent[] = [];
  const object = body?.object;
  for (const entry of body?.entry ?? []) {
    if (object === "page" || object === "instagram") {
      const channelType = object === "page" ? "MESSENGER" : "INSTAGRAM";
      for (const ev of entry.messaging ?? []) {
        const m = ev.message;
        if (!m || m.is_echo) continue;
        const msg: InboundMessage = {
          kind: "message",
          channelType,
          channelExternalId: String(entry.id),
          externalMessageId: m.mid,
          threadId: ev.sender.id,
          sender: { externalUserId: ev.sender.id },
          text: m.text,
          attachments: (m.attachments ?? []).map((a: any) => ({ type: a.type, url: a.payload?.url })),
          timestamp: ev.timestamp ?? Date.now(),
          replyWindowHours: 24,
        };
        const ref = ev.referral ?? m.referral;
        if (ref) msg.referral = { source: ref.source, adId: ref.ad_id, adTitle: ref.ads_context_data?.ad_title, postId: ref.ads_context_data?.post_id };
        out.push(msg);
      }
      for (const ch of entry.changes ?? []) {
        const v = ch.value ?? {};
        if (object === "page" && ch.field === "feed" && v.item === "comment" && v.verb === "add" && v.from?.id !== String(entry.id)) {
          out.push({
            kind: "comment",
            channelType: "MESSENGER",
            channelExternalId: String(entry.id),
            post: { externalId: v.post_id },
            comment: { externalId: v.comment_id, parentId: v.parent_id !== v.post_id ? v.parent_id : undefined, authorId: v.from?.id, authorName: v.from?.name ?? "Facebook user", text: v.message ?? "" },
            timestamp: (v.created_time ?? Date.now() / 1000) * 1000,
          });
        }
        if (object === "instagram" && ch.field === "comments" && v.from?.id !== String(entry.id)) {
          out.push({
            kind: "comment",
            channelType: "INSTAGRAM",
            channelExternalId: String(entry.id),
            post: { externalId: v.media?.id },
            comment: { externalId: v.id, parentId: v.parent_id, authorId: v.from?.id, authorName: v.from?.username ?? "Instagram user", text: v.text ?? "" },
            timestamp: Date.now(),
          });
        }
      }
    }
    if (object === "whatsapp_business_account") {
      for (const ch of entry.changes ?? []) {
        const v = ch.value ?? {};
        const phoneNumberId = v.metadata?.phone_number_id;
        const names = new Map<string, string>((v.contacts ?? []).map((c: any) => [c.wa_id, c.profile?.name]));
        for (const m of v.messages ?? []) {
          out.push({
            kind: "message",
            channelType: "WHATSAPP",
            channelExternalId: String(phoneNumberId),
            externalMessageId: m.id,
            threadId: m.from,
            sender: { externalUserId: m.from, name: names.get(m.from), phone: m.from },
            text: m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title,
            attachments: ["image", "audio", "document", "video"].includes(m.type) ? [{ type: m.type }] : [],
            referral: m.referral ? { source: "ad", adId: m.referral.source_id, adTitle: m.referral.headline } : undefined,
            timestamp: Number(m.timestamp) * 1000,
            replyWindowHours: 24,
          });
        }
      }
    }
  }
  return out;
}
