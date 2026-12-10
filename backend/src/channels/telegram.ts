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
  if (m.voice) attachments.push({ type: "audio" });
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
