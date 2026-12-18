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
  async commentOnPost(channel, postId, text) {
    const res = await postJson(graph(`${postId}/comments?access_token=${encodeURIComponent(token(channel))}`), { message: text });
    return { externalId: res.id };
  },
};

type PubChannel = Parameters<NonNullable<ChannelAdapter["publishPost"]>>[0];
type PubPost = Parameters<NonNullable<ChannelAdapter["publishPost"]>>[1];

/**
 * Facebook mentions: a numeric page id becomes an @[id] tag (needs the page mention permission), a name is written as @name.
 * Facebook has no public API to invite a collab co-author, so collaborators are mentioned in the caption instead.
 */
function facebookCaption(post: PubPost) {
  const tags = [...(post.mentions ?? []), ...(post.collaborators ?? [])].map((m) => m.trim().replace(/^@/, "")).filter(Boolean);
  const line = [...new Set(tags)].map((m) => (/^\d{5,}$/.test(m) ? `@[${m}]` : `@${m}`)).join(" ");
  return line ? `${post.caption}\n\n${line}` : post.caption;
}

/** Facebook page post: text (+ link), one photo, several photos, a video, a reel, or a photo story. */
async function publishFacebook(channel: PubChannel, post: PubPost) {
  const t = encodeURIComponent(token(channel));
  const pageId = channel.externalId;
  const caption = facebookCaption(post);
  const format = post.format ?? "post";
  let id: string;
  if (format === "story") {
    if (!post.mediaUrls.length) throw new Error("A Facebook story needs a picture");
    const photo = (await postJson(graph(`${pageId}/photos?access_token=${t}`), { url: post.mediaUrls[0], published: false })).id;
    id = (await postJson(graph(`${pageId}/photo_stories?access_token=${t}`), { photo_id: photo })).post_id;
    return { externalId: id, url: `https://www.facebook.com/${pageId}` };
  }
  if (format === "reel") {
    if (!post.videoUrl) throw new Error("A reel needs a video link");
    const start = await postJson(graph(`${pageId}/video_reels?access_token=${t}`), { upload_phase: "start" });
    await postJson(`https://rupload.facebook.com/video-upload/${env.META_GRAPH_VERSION}/${start.video_id}`, undefined, { Authorization: `OAuth ${token(channel)}`, file_url: post.videoUrl });
    await postJson(graph(`${pageId}/video_reels?access_token=${t}`), { upload_phase: "finish", video_id: start.video_id, video_state: "PUBLISHED", description: caption });
    return { externalId: String(start.video_id), url: `https://www.facebook.com/reel/${start.video_id}` };
  }
  if (post.videoUrl) {
    id = (await postJson(graph(`${pageId}/videos?access_token=${t}`), { file_url: post.videoUrl, description: caption })).id;
  } else if (post.mediaUrls.length === 1) {
    const res = await postJson(graph(`${pageId}/photos?access_token=${t}`), { url: post.mediaUrls[0], caption });
    id = res.post_id ?? res.id;
  } else if (post.mediaUrls.length > 1) {
    const media: string[] = [];
    for (const url of post.mediaUrls.slice(0, 10)) media.push((await postJson(graph(`${pageId}/photos?access_token=${t}`), { url, published: false })).id);
    id = (await postJson(graph(`${pageId}/feed?access_token=${t}`), { message: caption, attached_media: media.map((m) => ({ media_fbid: m })) })).id;
  } else {
    id = (await postJson(graph(`${pageId}/feed?access_token=${t}`), { message: caption, ...(post.link ? { link: post.link } : {}) })).id;
  }
  return { externalId: id, url: `https://www.facebook.com/${id}` };
}

const igUsers = (list?: string[]) => [...new Set((list ?? []).map((m) => m.trim().replace(/^@/, "")).filter((m) => /^[A-Za-z0-9._]{1,30}$/.test(m)))];

/** Instagram makes video containers in the background: wait until one is ready before publishing it. */
async function waitForContainer(id: string, t: string) {
  for (let i = 0; i < 30; i++) {
    const res: any = await fetch(graph(`${id}?fields=status_code&access_token=${t}`)).then((r) => r.json()).catch(() => ({}));
    if (res.status_code === "FINISHED") return;
    if (res.status_code === "ERROR" || res.status_code === "EXPIRED") throw new Error("Instagram could not process the video");
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error("Instagram is still processing the video. Try publishing again in a minute.");
}

/**
 * Instagram: a container is created, then published. Several pictures become a carousel, a video becomes a reel.
 * Collaborators (up to 3) get a collab invite; mentions are tagged on the picture or reel.
 */
async function publishInstagram(channel: PubChannel, post: PubPost) {
  const t = encodeURIComponent(token(channel));
  const ig = channel.externalId;
  const format = post.format ?? "post";
  const collaborators = igUsers(post.collaborators).slice(0, 3);
  const tagged = igUsers(post.mentions);
  const userTags = tagged.length ? tagged.slice(0, 20).map((username, i) => ({ username, x: 0.2 + ((i * 0.15) % 0.6), y: 0.8 })) : undefined;
  const extra = { ...(collaborators.length ? { collaborators } : {}) };
  let creation: string;
  if (format === "story") {
    if (!post.videoUrl && !post.mediaUrls.length) throw new Error("An Instagram story needs a picture or a video");
    creation = (await postJson(graph(`${ig}/media?access_token=${t}`), { media_type: "STORIES", ...(post.videoUrl ? { video_url: post.videoUrl } : { image_url: post.mediaUrls[0] }) })).id;
    if (post.videoUrl) await waitForContainer(creation, t);
  } else if (format === "reel" || post.videoUrl) {
    if (!post.videoUrl) throw new Error("A reel needs a video link");
    creation = (await postJson(graph(`${ig}/media?access_token=${t}`), { media_type: "REELS", video_url: post.videoUrl, caption: post.caption, share_to_feed: true, ...(tagged.length ? { user_tags: tagged.map((username) => ({ username })) } : {}), ...extra })).id;
    await waitForContainer(creation, t);
  } else if (!post.mediaUrls.length) {
    throw new Error("Instagram posts need at least one picture");
  } else if (post.mediaUrls.length === 1) {
    creation = (await postJson(graph(`${ig}/media?access_token=${t}`), { image_url: post.mediaUrls[0], caption: post.caption, ...(userTags ? { user_tags: userTags } : {}), ...extra })).id;
  } else {
    const children: string[] = [];
    for (const [i, url] of post.mediaUrls.slice(0, 10).entries()) children.push((await postJson(graph(`${ig}/media?access_token=${t}`), { image_url: url, is_carousel_item: true, ...(i === 0 && userTags ? { user_tags: userTags } : {}) })).id);
    creation = (await postJson(graph(`${ig}/media?access_token=${t}`), { media_type: "CAROUSEL", children: children.join(","), caption: post.caption, ...extra })).id;
  }
  const res = await postJson(graph(`${ig}/media_publish?access_token=${t}`), { creation_id: creation });
  const link: any = await fetch(graph(`${res.id}?fields=permalink&access_token=${t}`)).then((r) => r.json()).catch(() => ({}));
  return { externalId: res.id, url: link.permalink };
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
  async commentOnPost(channel, mediaId, text) {
    const res = await postJson(graph(`${mediaId}/comments?access_token=${encodeURIComponent(token(channel))}`), { message: text });
    return { externalId: res.id };
  },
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
            attachments: ["image", "audio", "document", "video"].includes(m.type) ? [{ type: m.type, id: m[m.type]?.id, mime: m[m.type]?.mime_type }] : [],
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
