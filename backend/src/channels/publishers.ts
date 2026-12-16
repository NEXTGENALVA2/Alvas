import type { Channel } from "../generated/prisma/client.ts";
import { env } from "../config/env.ts";
import { decrypt } from "../lib/crypto.ts";
import type { ChannelAdapter, OutboundPost, PublishResult } from "./types.ts";
import { accessToken } from "./tokens.ts";
import { composeText, splitTitle } from "./postText.ts";

/**
 * Posting adapters for X, Threads, LinkedIn, Pinterest, Reddit, Bluesky, Mastodon, Tumblr, Google Business Profile
 * and Discord. They post only: none of these gives a shop a customer chat API worth using.
 * Written against each platform's documented API; run one real post per platform before relying on it.
 */
const settingsOf = (c: Channel) => (c.settings ?? {}) as Record<string, any>;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const noChat = async (): Promise<never> => {
  throw new Error("This platform is for posting only: it has no customer chat");
};
const bytes = (b: Buffer) => new Uint8Array(b);

async function download(url: string, maxMB: number): Promise<{ buf: Buffer; type: string }> {
  const res = await fetch(url, { signal: AbortSignal.timeout(180_000) });
  if (!res.ok) throw new Error(`Could not download ${url} (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxMB * 1024 * 1024) throw new Error(`The file at ${url} is larger than ${maxMB} MB`);
  const type = res.headers.get("content-type")?.split(";")[0]?.trim() || (/\.png($|\?)/i.test(url) ? "image/png" : /\.(mp4|mov)($|\?)/i.test(url) ? "video/mp4" : "image/jpeg");
  return { buf, type };
}

/** fetch + JSON + a readable error that names the platform. */
async function call(who: string, url: string, init: RequestInit & { timeout?: number } = {}): Promise<any> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(init.timeout ?? 30_000) });
  const text = await res.text();
  let data: any = text;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {}
  if (!res.ok) {
    const msg = typeof data === "object" ? data.detail || data.message || data.error_description || data.error?.message || data.errors?.[0]?.message || data.title || JSON.stringify(data) : String(data);
    throw new Error(`${who}: ${String(msg).slice(0, 260)} (${res.status})`);
  }
  return data;
}
const jsonInit = (token: string, body: unknown, extra: Record<string, string> = {}): RequestInit => ({ method: "POST", headers: { Authorization: `Bearer ${token}`, "content-type": "application/json", ...extra }, body: JSON.stringify(body) });

/* ============================== X ============================== */
const XAPI = "https://api.x.com/2";
async function xUpload(token: string, url: string, video: boolean): Promise<string> {
  const auth = { Authorization: `Bearer ${token}` };
  const { buf, type } = await download(url, video ? 512 : 5);
  const init = await call("X", `${XAPI}/media/upload/initialize`, jsonInit(token, { media_type: type, total_bytes: buf.length, media_category: video ? "tweet_video" : "tweet_image" }));
  const id = String(init.data?.id ?? init.id);
  const CHUNK = 4 * 1024 * 1024;
  for (let at = 0, seg = 0; at < buf.length; at += CHUNK, seg++) {
    const fd = new FormData();
    fd.append("media", new Blob([bytes(buf.subarray(at, at + CHUNK))], { type }), "media");
    fd.append("segment_index", String(seg));
    await call("X", `${XAPI}/media/upload/${id}/append`, { method: "POST", headers: auth, body: fd, timeout: 120_000 });
  }
  const fin = await call("X", `${XAPI}/media/upload/${id}/finalize`, { method: "POST", headers: auth });
  let info = fin.data?.processing_info;
  for (let tries = 0; info && info.state !== "succeeded" && tries < 90; tries++) {
    if (info.state === "failed") throw new Error(`X could not process the video: ${info.error?.message ?? "unknown error"}`);
    await sleep(Math.max(1, info.check_after_secs ?? 3) * 1000);
    info = (await call("X", `${XAPI}/media/upload?command=STATUS&media_id=${id}`, { headers: auth })).data?.processing_info;
  }
  return id;
}
export const x: ChannelAdapter = {
  sendMessage: noChat,
  async publishPost(channel, post) {
    const token = await accessToken(channel);
    const ids = post.videoUrl ? [await xUpload(token, post.videoUrl, true)] : await Promise.all(post.mediaUrls.slice(0, 4).map((u) => xUpload(token, u, false)));
    const res = await call("X", `${XAPI}/tweets`, jsonInit(token, { text: composeText(post, { link: true }), ...(ids.length ? { media: { media_ids: ids } } : {}) }));
    return { externalId: res.data.id, url: `https://x.com/i/web/status/${res.data.id}` };
  },
  async commentOnPost(channel, postId, text) {
    const res = await call("X", `${XAPI}/tweets`, jsonInit(await accessToken(channel), { text, reply: { in_reply_to_tweet_id: postId } }));
    return { externalId: res.data.id };
  },
};

/* ============================== Threads ============================== */
const TH = "https://graph.threads.net/v1.0";
async function thContainer(uid: string, token: string, params: Record<string, string>): Promise<string> {
  const res = await call("Threads", `${TH}/${uid}/threads`, { method: "POST", body: new URLSearchParams({ ...params, access_token: token }) });
  return res.id;
}
async function thReady(id: string, token: string) {
  for (let i = 0; i < 60; i++) {
    const s = await call("Threads", `${TH}/${id}?fields=status,error_message&access_token=${encodeURIComponent(token)}`);
    if (s.status === "FINISHED" || s.status === "PUBLISHED") return;
    if (s.status === "ERROR" || s.status === "EXPIRED") throw new Error(`Threads could not use the media: ${s.error_message ?? s.status}`);
    await sleep(3000);
  }
  throw new Error("Threads took too long to process the media");
}
async function thPublish(uid: string, token: string, creationId: string) {
  await thReady(creationId, token);
  const res = await call("Threads", `${TH}/${uid}/threads_publish`, { method: "POST", body: new URLSearchParams({ creation_id: creationId, access_token: token }) });
  return res.id as string;
}
export const threads: ChannelAdapter = {
  sendMessage: noChat,
  async publishPost(channel, post) {
    const token = await accessToken(channel);
    const uid = channel.externalId;
    const text = composeText(post, { link: true });
    let id: string;
    if (post.videoUrl) id = await thContainer(uid, token, { media_type: "VIDEO", video_url: post.videoUrl, text });
    else if (post.mediaUrls.length > 1) {
      const children: string[] = [];
      for (const u of post.mediaUrls.slice(0, 20)) children.push(await thContainer(uid, token, { media_type: "IMAGE", image_url: u, is_carousel_item: "true" }));
      for (const c of children) await thReady(c, token);
      id = await thContainer(uid, token, { media_type: "CAROUSEL", children: children.join(","), text });
    } else if (post.mediaUrls.length) id = await thContainer(uid, token, { media_type: "IMAGE", image_url: post.mediaUrls[0], text });
    else id = await thContainer(uid, token, { media_type: "TEXT", text });
    const postId = await thPublish(uid, token, id);
    const link = await call("Threads", `${TH}/${postId}?fields=permalink&access_token=${encodeURIComponent(token)}`).catch(() => null);
    return { externalId: postId, url: link?.permalink };
  },
  async commentOnPost(channel, postId, text) {
    const token = await accessToken(channel);
    const id = await thContainer(channel.externalId, token, { media_type: "TEXT", text, reply_to_id: postId });
    return { externalId: await thPublish(channel.externalId, token, id) };
  },
};

/* ============================== LinkedIn ============================== */
const LI = "https://api.linkedin.com/rest";
const liHeaders = (token: string) => ({ Authorization: `Bearer ${token}`, "LinkedIn-Version": env.LINKEDIN_VERSION, "X-Restli-Protocol-Version": "2.0.0", "content-type": "application/json" });
/** LinkedIn's "little text" format: these characters must be escaped or the post is cut off at them. */
const liEscape = (s: string) => s.replace(/[\\|{}@[\]()<>#*_~]/g, (c) => `\\${c}`);
async function liImage(token: string, owner: string, url: string): Promise<string> {
  const init = await call("LinkedIn", `${LI}/images?action=initializeUpload`, { method: "POST", headers: liHeaders(token), body: JSON.stringify({ initializeUploadRequest: { owner } }) });
  const { buf, type } = await download(url, 20);
  const up = await fetch(init.value.uploadUrl, { method: "PUT", headers: { Authorization: `Bearer ${token}`, "content-type": type }, body: bytes(buf) });
  if (!up.ok) throw new Error(`LinkedIn did not take the picture (${up.status})`);
  return init.value.image;
}
async function liVideo(token: string, owner: string, url: string): Promise<string> {
  const { buf } = await download(url, 500);
  const init = await call("LinkedIn", `${LI}/videos?action=initializeUpload`, { method: "POST", headers: liHeaders(token), body: JSON.stringify({ initializeUploadRequest: { owner, fileSizeBytes: buf.length, uploadCaptions: false, uploadThumbnail: false } }) });
  const etags: string[] = [];
  for (const part of init.value.uploadInstructions) {
    const res = await fetch(part.uploadUrl, { method: "PUT", headers: { "content-type": "application/octet-stream" }, body: bytes(buf.subarray(part.firstByte, part.lastByte + 1)), signal: AbortSignal.timeout(180_000) });
    if (!res.ok) throw new Error(`LinkedIn did not take the video (${res.status})`);
    etags.push(res.headers.get("etag") ?? "");
  }
  await call("LinkedIn", `${LI}/videos?action=finalizeUpload`, { method: "POST", headers: liHeaders(token), body: JSON.stringify({ finalizeUploadRequest: { video: init.value.video, uploadToken: init.value.uploadToken ?? "", uploadedPartIds: etags } }) });
  return init.value.video;
}
export const linkedin: ChannelAdapter = {
  sendMessage: noChat,
  async publishPost(channel, post) {
    const token = await accessToken(channel);
    const author = channel.externalId;
    const media = !!(post.videoUrl || post.mediaUrls.length);
    let content: any;
    if (post.videoUrl) content = { media: { id: await liVideo(token, author, post.videoUrl), title: splitTitle(post.caption, 200).title } };
    else if (post.mediaUrls.length === 1) content = { media: { id: await liImage(token, author, post.mediaUrls[0]) } };
    else if (post.mediaUrls.length > 1) content = { multiImage: { images: await Promise.all(post.mediaUrls.slice(0, 20).map(async (u) => ({ id: await liImage(token, author, u) }))) } };
    else if (post.link) content = { article: { source: post.link, title: splitTitle(post.caption, 200).title } };
    const body = {
      author, commentary: liEscape(composeText(post, { link: media })), visibility: "PUBLIC",
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      lifecycleState: "PUBLISHED", isReshareDisabledByAuthor: false, ...(content ? { content } : {}),
    };
    const res = await fetch(`${LI}/posts`, { method: "POST", headers: liHeaders(token), body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`LinkedIn: ${(await res.text()).slice(0, 260)} (${res.status})`);
    const urn = res.headers.get("x-restli-id") ?? "";
    return { externalId: urn, url: urn ? `https://www.linkedin.com/feed/update/${urn}/` : undefined };
  },
  async commentOnPost(channel, urn, text) {
    const token = await accessToken(channel);
    const res = await fetch(`${LI}/socialActions/${encodeURIComponent(urn)}/comments`, { method: "POST", headers: liHeaders(token), body: JSON.stringify({ actor: channel.externalId, object: urn, message: { text } }) });
    if (!res.ok) throw new Error(`LinkedIn: ${(await res.text()).slice(0, 200)}`);
    return { externalId: res.headers.get("x-restli-id") ?? undefined };
  },
};

/* ============================== Pinterest ============================== */
const PI = "https://api.pinterest.com/v5";
async function piVideo(token: string, url: string): Promise<string> {
  const reg = await call("Pinterest", `${PI}/media`, jsonInit(token, { media_type: "video" }));
  const { buf, type } = await download(url, 2000);
  const fd = new FormData();
  for (const [k, v] of Object.entries(reg.upload_parameters ?? {})) fd.append(k, String(v));
  fd.append("file", new Blob([bytes(buf)], { type }), "video.mp4");
  const up = await fetch(reg.upload_url, { method: "POST", body: fd, signal: AbortSignal.timeout(300_000) });
  if (!up.ok) throw new Error(`Pinterest did not take the video (${up.status})`);
  for (let i = 0; i < 100; i++) {
    const s = await call("Pinterest", `${PI}/media/${reg.media_id}`, { headers: { Authorization: `Bearer ${token}` } });
    if (s.status === "succeeded") return String(reg.media_id);
    if (s.status === "failed") throw new Error("Pinterest could not process the video");
    await sleep(3000);
  }
  throw new Error("Pinterest took too long to process the video");
}
export const pinterest: ChannelAdapter = {
  sendMessage: noChat,
  async publishPost(channel, post) {
    const token = await accessToken(channel);
    const board = settingsOf(channel).boardId;
    if (!board) throw new Error("Pick the board to pin to in Channels");
    const { title, body } = splitTitle(post.caption, 100);
    const media_source = post.videoUrl
      ? { source_type: "video_id", media_id: await piVideo(token, post.videoUrl), ...(post.mediaUrls[0] ? { cover_image_url: post.mediaUrls[0] } : { cover_image_key_frame_time: 1 }) }
      : { source_type: "image_url", url: post.mediaUrls[0] };
    const res = await call("Pinterest", `${PI}/pins`, jsonInit(token, { board_id: board, title, description: composeText(post, { caption: body || post.caption }).slice(0, 500), link: post.link || undefined, alt_text: title.slice(0, 500), media_source }));
    return { externalId: res.id, url: `https://www.pinterest.com/pin/${res.id}/` };
  },
};

/* ============================== Reddit ============================== */
const RD = "https://oauth.reddit.com";
const rdInit = (token: string, form: Record<string, string>): RequestInit => ({ method: "POST", headers: { Authorization: `Bearer ${token}`, "user-agent": "web:dakghor-posts:1.0", "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ api_type: "json", ...form }) });
const rdErrors = (res: any) => {
  const errs = res?.json?.errors ?? [];
  if (errs.length) throw new Error(`Reddit: ${errs.map((e: any[]) => e.slice(1).filter(Boolean).join(" ")).join("; ")}`);
};
export const reddit: ChannelAdapter = {
  sendMessage: noChat,
  /** A link post when there is a link, picture or video; otherwise a text post. The rest of the caption goes in as the first comment of a link post. */
  async publishPost(channel, post) {
    const token = await accessToken(channel);
    const sr = String(settingsOf(channel).subreddit || `u_${channel.externalId}`).replace(/^\/?(r|u)\//i, (_m, k) => (k.toLowerCase() === "u" ? "u_" : ""));
    const { title, body } = splitTitle(post.caption, 300);
    const url = post.link || post.mediaUrls[0] || post.videoUrl;
    const text = composeText(post, { caption: body });
    const res = await call("Reddit", `${RD}/api/submit`, rdInit(token, { sr, title, resubmit: "true", ...(url ? { kind: "link", url } : { kind: "self", text }) }));
    rdErrors(res);
    const name = res.json.data.name as string;
    if (url && text) await call("Reddit", `${RD}/api/comment`, rdInit(token, { thing_id: name, text })).catch(() => {});
    return { externalId: name, url: res.json.data.url };
  },
  async commentOnPost(channel, name, text) {
    const res = await call("Reddit", `${RD}/api/comment`, rdInit(await accessToken(channel), { thing_id: name, text }));
    rdErrors(res);
    return { externalId: res.json?.data?.things?.[0]?.data?.name };
  },
};

/* ============================== Bluesky ============================== */
async function bsky(channel: Channel) {
  const pds = String(settingsOf(channel).pds || "https://bsky.social").replace(/\/$/, "");
  if (!channel.secretEnc) throw new Error("Bluesky needs the app password: connect it again in Channels");
  const s = await call("Bluesky", `${pds}/xrpc/com.atproto.server.createSession`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ identifier: channel.externalId, password: decrypt(channel.secretEnc) }) });
  return { pds, did: s.did as string, handle: s.handle as string, auth: { Authorization: `Bearer ${s.accessJwt}` } };
}
/** Links and hashtags become clickable through facets, which point at UTF-8 byte ranges. */
function facets(text: string) {
  const enc = new TextEncoder();
  const at = (i: number) => enc.encode(text.slice(0, i)).length;
  const out: any[] = [];
  for (const m of text.matchAll(/https?:\/\/[^\s]+/g)) out.push({ index: { byteStart: at(m.index!), byteEnd: at(m.index! + m[0].length) }, features: [{ $type: "app.bsky.richtext.facet#link", uri: m[0] }] });
  for (const m of text.matchAll(/(^|\s)(#[^\s#]+)/gu)) {
    const start = m.index! + m[1].length;
    out.push({ index: { byteStart: at(start), byteEnd: at(start + m[2].length) }, features: [{ $type: "app.bsky.richtext.facet#tag", tag: m[2].slice(1) }] });
  }
  return out;
}
async function bskyPost(channel: Channel, record: Record<string, unknown>) {
  const s = await bsky(channel);
  const res = await call("Bluesky", `${s.pds}/xrpc/com.atproto.repo.createRecord`, { method: "POST", headers: { ...s.auth, "content-type": "application/json" }, body: JSON.stringify({ repo: s.did, collection: "app.bsky.feed.post", record: { $type: "app.bsky.feed.post", createdAt: new Date().toISOString(), ...record } }) });
  return { s, uri: res.uri as string, cid: res.cid as string };
}
export const bluesky: ChannelAdapter = {
  sendMessage: noChat,
  async publishPost(channel, post) {
    const text = composeText(post, { link: true, videoLink: true });
    const s = await bsky(channel);
    let embed: any;
    if (post.mediaUrls.length) {
      const images = [];
      for (const u of post.mediaUrls.slice(0, 4)) {
        const { buf, type } = await download(u, 5);
        if (buf.length > 1_000_000) throw new Error(`Bluesky takes pictures up to 1 MB; ${u} is ${(buf.length / 1048576).toFixed(1)} MB`);
        const up = await call("Bluesky", `${s.pds}/xrpc/com.atproto.repo.uploadBlob`, { method: "POST", headers: { ...s.auth, "content-type": type }, body: bytes(buf) });
        images.push({ alt: splitTitle(post.caption, 120).title, image: up.blob });
      }
      embed = { $type: "app.bsky.embed.images", images };
    } else if (post.link) embed = { $type: "app.bsky.embed.external", external: { uri: post.link, title: splitTitle(post.caption, 120).title, description: "" } };
    const res = await call("Bluesky", `${s.pds}/xrpc/com.atproto.repo.createRecord`, { method: "POST", headers: { ...s.auth, "content-type": "application/json" }, body: JSON.stringify({ repo: s.did, collection: "app.bsky.feed.post", record: { $type: "app.bsky.feed.post", text, facets: facets(text), createdAt: new Date().toISOString(), ...(embed ? { embed } : {}) } }) });
    return { externalId: `${res.uri}|${res.cid}`, url: `https://bsky.app/profile/${s.handle}/post/${String(res.uri).split("/").pop()}` };
  },
  async commentOnPost(channel, ref, text) {
    const [uri, cid] = ref.split("|");
    const res = await bskyPost(channel, { text, facets: facets(text), reply: { root: { uri, cid }, parent: { uri, cid } } });
    return { externalId: `${res.uri}|${res.cid}` };
  },
};

/* ============================== Mastodon ============================== */
const mastoBase = (c: Channel) => {
  const base = String(settingsOf(c).instance || "").replace(/\/$/, "");
  if (!/^https:\/\//.test(base)) throw new Error("Set the Mastodon server address in Channels");
  return base;
};
async function mastoMedia(base: string, token: string, url: string, video: boolean): Promise<string> {
  const { buf, type } = await download(url, video ? 99 : 16);
  const fd = new FormData();
  fd.append("file", new Blob([bytes(buf)], { type }), video ? "video.mp4" : "picture");
  let m = await call("Mastodon", `${base}/api/v2/media`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: fd, timeout: 180_000 });
  for (let i = 0; !m.url && i < 60; i++) {
    await sleep(2000);
    m = await call("Mastodon", `${base}/api/v1/media/${m.id}`, { headers: { Authorization: `Bearer ${token}` } });
  }
  return m.id;
}
export const mastodon: ChannelAdapter = {
  sendMessage: noChat,
  async publishPost(channel, post: OutboundPost): Promise<PublishResult> {
    const token = await accessToken(channel);
    const base = mastoBase(channel);
    const media_ids = post.videoUrl ? [await mastoMedia(base, token, post.videoUrl, true)] : await Promise.all(post.mediaUrls.slice(0, 4).map((u) => mastoMedia(base, token, u, false)));
    const res = await call("Mastodon", `${base}/api/v1/statuses`, jsonInit(token, { status: composeText(post, { link: true }), media_ids, visibility: "public" }, { "Idempotency-Key": `dk-${channel.id}-${Date.now()}` }));
    return { externalId: res.id, url: res.url };
  },
  async commentOnPost(channel, id, text) {
    const res = await call("Mastodon", `${mastoBase(channel)}/api/v1/statuses`, jsonInit(await accessToken(channel), { status: text, in_reply_to_id: id, visibility: "public" }));
    return { externalId: res.id };
  },
};

/* ============================== Tumblr ============================== */
export const tumblr: ChannelAdapter = {
  sendMessage: noChat,
  async publishPost(channel, post) {
    const token = await accessToken(channel);
    const blog = channel.externalId.replace(/\.tumblr\.com$/i, "");
    const ident = blog.includes(".") ? blog : `${blog}.tumblr.com`;
    const tags = [...post.caption.matchAll(/#([^\s#]+)/gu)].map((m) => m[1]).slice(0, 30);
    const content: any[] = [{ type: "text", text: composeText(post) }];
    for (const u of post.mediaUrls.slice(0, 10)) content.push({ type: "image", media: [{ url: u }] });
    if (post.videoUrl) content.push({ type: "video", url: post.videoUrl });
    if (post.link) content.push({ type: "link", url: post.link });
    const res = await call("Tumblr", `https://api.tumblr.com/v2/blog/${encodeURIComponent(ident)}/posts`, jsonInit(token, { content, tags: tags.join(","), state: "published" }));
    const id = String(res.response?.id ?? res.response?.id_string);
    return { externalId: id, url: `https://www.tumblr.com/${blog}/${id}` };
  },
};

/* ============================== Google Business Profile ============================== */
export const googleBusiness: ChannelAdapter = {
  sendMessage: noChat,
  async publishPost(channel, post) {
    const token = await accessToken(channel);
    const s = settingsOf(channel);
    const body = {
      languageCode: s.language || "en", topicType: "STANDARD", summary: composeText(post, { videoLink: true }).slice(0, 1500),
      ...(post.mediaUrls[0] ? { media: [{ mediaFormat: "PHOTO", sourceUrl: post.mediaUrls[0] }] } : {}),
      ...(post.link ? { callToAction: { actionType: s.cta || "LEARN_MORE", url: post.link } } : {}),
    };
    const res = await call("Google Business", `https://mybusiness.googleapis.com/v4/${channel.externalId}/localPosts`, jsonInit(token, body));
    return { externalId: res.name, url: res.searchUrl };
  },
};

/* ============================== Discord ============================== */
export const discord: ChannelAdapter = {
  sendMessage: noChat,
  async publishPost(channel, post) {
    if (!channel.secretEnc) throw new Error("Add the Discord webhook link in Channels");
    const hook = decrypt(channel.secretEnc);
    const res = await call("Discord", `${hook}?wait=true`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ content: composeText(post, { link: true, videoLink: true }).slice(0, 2000), embeds: post.mediaUrls.slice(0, 10).map((u) => ({ image: { url: u } })), allowed_mentions: { parse: [] } }) });
    return { externalId: res.id, url: res.guild_id ? `https://discord.com/channels/${res.guild_id}/${res.channel_id}/${res.id}` : undefined };
  },
};
