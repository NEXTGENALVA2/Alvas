import type { ChannelAdapter, InboundMessage } from "./types.ts";
import { decrypt } from "../lib/crypto.ts";
import { postJson } from "./http.ts";

const api = (token: string, method: string) => `https://api.telegram.org/bot${token}/${method}`;

export const telegram: ChannelAdapter = {
  async sendMessage(channel, threadId, text) {
    const token = decrypt(channel.accessTokenEnc!);
    const res = await postJson(api(token, "sendMessage"), { chat_id: threadId, text });
    return { externalId: String(res.result?.message_id ?? "") };
  },
  /** Posts go to the Telegram channel set in the channel's settings (the bot must be an admin there). */
  async publishPost(channel, post) {
    const chatId = (channel.settings as any)?.postChatId;
    if (!chatId) throw new Error("Set the Telegram channel to post to (for example @myshop) in this channel's settings");
    const token = decrypt(channel.accessTokenEnc!);
    const tags = [...new Set([...(post.mentions ?? []), ...(post.collaborators ?? [])].map((m) => m.trim().replace(/^@/, "")).filter(Boolean))];
    const text = [post.caption, post.link, tags.length ? tags.map((m) => `@${m}`).join(" ") : ""].filter(Boolean).join("\n\n");
    let res: any;
    if (post.videoUrl) res = await postJson(api(token, "sendVideo"), { chat_id: chatId, video: post.videoUrl, caption: text.slice(0, 1024) });
    else if (post.mediaUrls.length > 1) res = await postJson(api(token, "sendMediaGroup"), { chat_id: chatId, media: post.mediaUrls.slice(0, 10).map((u, i) => ({ type: "photo", media: u, ...(i === 0 ? { caption: text.slice(0, 1024) } : {}) })) });
    else if (post.mediaUrls.length === 1) res = await postJson(api(token, "sendPhoto"), { chat_id: chatId, photo: post.mediaUrls[0], caption: text.slice(0, 1024) });
    else res = await postJson(api(token, "sendMessage"), { chat_id: chatId, text });
    const msg = Array.isArray(res.result) ? res.result[0] : res.result;
    const user = String(chatId).startsWith("@") ? String(chatId).slice(1) : null;
    return { externalId: String(msg?.message_id ?? ""), url: user && msg?.message_id ? `https://t.me/${user}/${msg.message_id}` : undefined };
  },
};

/** Register our webhook URL with Telegram when a bot is connected. */
export async function setTelegramWebhook(token: string, url: string, secret: string) {
  return postJson(api(token, "setWebhook"), { url, secret_token: secret, allowed_updates: ["message", "edited_message"] });
}

export async function telegramGetMe(token: string): Promise<{ id: number; username: string; first_name: string }> {
  const res = await postJson(api(token, "getMe"), {});
  return res.result;
}

export function parseTelegramUpdate(update: any, botId: string): InboundMessage | null {
  const m = update.message ?? update.edited_message;
  if (!m || !m.chat) return null;
  const from = m.from ?? {};
  const name = [from.first_name, from.last_name].filter(Boolean).join(" ") || from.username || "Telegram user";
  const attachments: InboundMessage["attachments"] = [];
  if (m.photo) attachments.push({ type: "image" });
  if (m.voice) attachments.push({ type: "audio", id: m.voice.file_id, mime: m.voice.mime_type ?? "audio/ogg", duration: m.voice.duration });
  if (m.audio) attachments.push({ type: "audio", id: m.audio.file_id, mime: m.audio.mime_type ?? "audio/mpeg", duration: m.audio.duration });
  if (m.document) attachments.push({ type: "file" });
  return {
    kind: "message",
    channelType: "TELEGRAM",
    channelExternalId: botId,
    externalMessageId: `${m.chat.id}:${m.message_id}`,
    threadId: String(m.chat.id),
    sender: { externalUserId: String(from.id ?? m.chat.id), name, phone: m.contact?.phone_number },
    text: m.text ?? m.caption,
    attachments,
    timestamp: (m.date ?? Date.now() / 1000) * 1000,
  };
}
