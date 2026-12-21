/**
 * Voice messages to text.
 *
 * The audio is fetched from the platform it came in on (a public link for Messenger and Instagram, the media id
 * with the page's token for WhatsApp, the file id with the bot token for Telegram), then sent to a speech-to-text
 * service: OpenAI (OPENAI_API_KEY, model gpt-4o-transcribe by default) or Deepgram (DEEPGRAM_API_KEY).
 * With neither key the transcript is a clearly labelled demo line so the button can be tried.
 * The text is kept on the message (meta.transcript) so it is only paid for once.
 */
import { prisma } from "../lib/prisma.ts";
import { env } from "../config/env.ts";
import { badRequest, notFound } from "../lib/errors.ts";
import { emitToWorkspace } from "../lib/realtime.ts";
import { addUsage } from "../lib/usage.ts";
import { accessToken } from "../channels/tokens.ts";
import { decrypt } from "../lib/crypto.ts";
import { getSettings } from "./settings.ts";
import type { Message } from "../generated/prisma/client.ts";

export interface Transcript {
  text: string;
  lang: string | null;
  provider: "openai" | "deepgram" | "demo";
  seconds: number | null;
  at: string;
  byId?: string | null;
}

type Media = { type: string; url?: string; id?: string; mime?: string; duration?: number };

export const transcribeProvider = (): Transcript["provider"] => (env.OPENAI_API_KEY ? "openai" : env.DEEPGRAM_API_KEY ? "deepgram" : "demo");

export function audioOf(m: Pick<Message, "type" | "media">): Media | null {
  const list = (Array.isArray(m.media) ? m.media : []) as Media[];
  return list.find((a) => a.type === "audio" || a.type === "voice" || (a.mime ?? "").startsWith("audio/")) ?? (m.type === "AUDIO" ? (list[0] ?? { type: "audio" }) : null);
}

/** Download the voice message from the platform. */
export async function fetchAudio(message: Message): Promise<{ bytes: Buffer; mime: string }> {
  const media = audioOf(message);
  if (!media) throw badRequest("This message has no voice recording");
  const channel = message.channelId ? await prisma.channel.findUnique({ where: { id: message.channelId } }) : null;
  const get = async (url: string, headers: Record<string, string> = {}) => {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw badRequest(`Could not download the voice message (${res.status}). It may have expired on the platform.`);
    const len = Number(res.headers.get("content-length") ?? 0);
    if (len > 25 * 1024 * 1024) throw badRequest("The voice message is too long to transcribe (over 25 MB)");
    return { bytes: Buffer.from(await res.arrayBuffer()), mime: media.mime || res.headers.get("content-type") || "audio/ogg" };
  };
  if (channel?.type === "WHATSAPP" && media.id) {
    const token = await accessToken(channel);
    const meta = await fetch(`https://graph.facebook.com/${env.META_GRAPH_VERSION}/${encodeURIComponent(media.id)}`, { headers: { authorization: `Bearer ${token}` } }).then((r) => r.json() as Promise<any>);
    if (!meta.url) throw badRequest(meta.error?.message ?? "WhatsApp did not give the media link");
    return get(meta.url, { authorization: `Bearer ${token}` });
  }
  if (channel?.type === "TELEGRAM" && media.id) {
    if (!channel.accessTokenEnc) throw badRequest("The Telegram bot is not connected");
    const token = decrypt(channel.accessTokenEnc);
    const file = await fetch(`https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(media.id)}`).then((r) => r.json() as Promise<any>);
    if (!file.ok) throw badRequest(file.description ?? "Telegram did not give the file");
    return get(`https://api.telegram.org/file/bot${token}/${file.result.file_path}`);
  }
  if (media.url && /^https:\/\//.test(media.url)) return get(media.url);
  throw badRequest("The platform did not send a link to this voice message");
}

const DEMO_LINES = [
  "আসসালামু আলাইকুম, আমি গতকাল একটা অর্ডার দিয়েছিলাম, ডেলিভারি কবে পাব জানাবেন?",
  "ভাইয়া, কালো রঙের টা কি স্টকে আছে? থাকলে দুইটা পাঠিয়ে দেন, ক্যাশ অন ডেলিভারি।",
  "Apu, size ta ektu boro hoye geche, exchange kora jabe? Ami Mirpur e thaki.",
  "আমার ঠিকানা হলো বাড়ি ১২, রোড ৪, ধানমন্ডি। আজকে বিকেলের মধ্যে দিতে পারবেন?",
  "Price ta koto? Ar Chittagong e delivery charge koto porbe?",
];

export async function speechToText(bytes: Buffer, mime: string, language: string): Promise<{ text: string; lang: string | null; seconds: number | null }> {
  const lang = language === "auto" ? undefined : language;
  if (env.OPENAI_API_KEY) {
    const form = new FormData();
    const ext = mime.includes("mpeg") ? "mp3" : mime.includes("mp4") || mime.includes("m4a") || mime.includes("aac") ? "m4a" : mime.includes("wav") ? "wav" : mime.includes("webm") ? "webm" : "ogg";
    form.append("file", new Blob([new Uint8Array(bytes)], { type: mime }), `voice.${ext}`);
    form.append("model", env.TRANSCRIBE_MODEL);
    if (lang) form.append("language", lang);
    form.append("response_format", "json");
    const res = await fetch("https://api.openai.com/v1/audio/transcriptions", { method: "POST", headers: { authorization: `Bearer ${env.OPENAI_API_KEY}` }, body: form, signal: AbortSignal.timeout(90_000) });
    const out = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) throw badRequest(`Transcription failed: ${out.error?.message ?? res.status}`);
    return { text: String(out.text ?? "").trim(), lang: out.language ?? lang ?? null, seconds: out.duration ?? null };
  }
  if (env.DEEPGRAM_API_KEY) {
    const qs = new URLSearchParams({ model: "nova-3", smart_format: "true", ...(lang ? { language: lang } : { detect_language: "true" }) });
    const res = await fetch(`https://api.deepgram.com/v1/listen?${qs}`, { method: "POST", headers: { authorization: `Token ${env.DEEPGRAM_API_KEY}`, "content-type": mime }, body: new Uint8Array(bytes), signal: AbortSignal.timeout(90_000) });
    const out = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) throw badRequest(`Transcription failed: ${out.err_msg ?? res.status}`);
    const alt = out.results?.channels?.[0]?.alternatives?.[0];
    return { text: String(alt?.transcript ?? "").trim(), lang: out.results?.channels?.[0]?.detected_language ?? lang ?? null, seconds: out.metadata?.duration ?? null };
  }
  throw new Error("no provider");
}

/** Transcribe one voice message and save the text on it. Returns the saved transcript; a second call reuses it. */
export async function transcribeMessage(workspaceId: string, messageId: string, byId: string | null, force = false): Promise<Transcript> {
  const message = await prisma.message.findFirst({ where: { id: messageId, workspaceId } });
  if (!message) throw notFound("Message");
  const meta = (message.meta && typeof message.meta === "object" ? message.meta : {}) as Record<string, any>;
  if (meta.transcript && !force) return meta.transcript as Transcript;
  const media = audioOf(message);
  if (!media) throw badRequest("This message has no voice recording");
  const { transcribe } = await getSettings(workspaceId);
  const provider = transcribeProvider();
  let result: { text: string; lang: string | null; seconds: number | null };
  if (provider === "demo") {
    // No speech-to-text key: a sample line, clearly marked as a demo in the inbox.
    const n = [...message.id].reduce((t, c) => t + c.charCodeAt(0), 0);
    result = { text: DEMO_LINES[n % DEMO_LINES.length], lang: "bn", seconds: media.duration ?? null };
  } else {
    const audio = await fetchAudio(message);
    result = await speechToText(audio.bytes, audio.mime, transcribe.language);
    if (!result.text) result.text = "(No speech heard in this recording)";
    // A voice minute costs about as much as a short AI reply.
    await addUsage(workspaceId, { aiCredits: Math.max(1, Math.ceil((result.seconds ?? 30) / 60)) });
  }
  const transcript: Transcript = { ...result, provider, at: new Date().toISOString(), byId };
  const updated = await prisma.message.update({ where: { id: message.id }, data: { meta: { ...meta, transcript } as any } });
  // A voice-only message now has words for the chat list and for the AI.
  if (!message.text) {
    await prisma.conversation.updateMany({ where: { id: message.conversationId, lastMessageAt: message.createdAt }, data: { lastMessagePreview: `🎤 ${result.text.slice(0, 130)}` } });
  }
  emitToWorkspace(workspaceId, "message.updated", { conversationId: message.conversationId, message: updated });
  return transcript;
}

/** Called for every incoming message: transcribes voice right away when the business turned that on. */
export async function autoTranscribe(workspaceId: string, message: Message) {
  if (!audioOf(message)) return;
  const { transcribe } = await getSettings(workspaceId);
  if (!transcribe.auto) return;
  await transcribeMessage(workspaceId, message.id, null).catch((err) => console.warn("[transcribe]", err?.message ?? err));
}
