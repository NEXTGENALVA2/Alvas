import type { ChannelAdapter, OutboundPost } from "./types.ts";
import { accessToken } from "./tokens.ts";
import { postJson } from "./http.ts";

/**
 * TikTok and YouTube are posting and comment channels: they have no customer chat API a shop can use.
 * Check the platforms' current docs and app review rules before going live; TikTok needs the Content Posting API
 * approved and the media domain verified for PULL_FROM_URL, YouTube needs the youtube.upload and youtube.force-ssl scopes.
 */
const noChat = async (): Promise<never> => {
  throw new Error("This platform does not let shops send private messages through its API");
};
const withTags = (p: OutboundPost) => {
  const tags = [...new Set([...(p.mentions ?? []), ...(p.collaborators ?? [])].map((m) => m.trim().replace(/^@/, "")).filter(Boolean))];
  return tags.length ? `${p.caption}\n\n${tags.map((m) => `@${m}`).join(" ")}` : p.caption;
};

const TT = "https://open.tiktokapis.com/v2";
export const tiktok: ChannelAdapter = {
  sendMessage: noChat,
  /** A video is pulled from its link; several pictures become a photo post. TikTok posts land in the creator's inbox to finish if direct posting is not approved. */
  async publishPost(channel, post) {
    const auth = { Authorization: `Bearer ${await accessToken(channel)}` };
    const text = withTags(post);
    const postInfo = { title: text.slice(0, 90), description: text.slice(0, 4000), privacy_level: "PUBLIC_TO_EVERYONE", disable_comment: false };
    let res: any;
    if (post.videoUrl) {
      res = await postJson(`${TT}/post/publish/video/init/`, { post_info: { ...postInfo, title: text.slice(0, 2200) }, source_info: { source: "PULL_FROM_URL", video_url: post.videoUrl } }, auth);
    } else if (post.mediaUrls.length) {
      res = await postJson(`${TT}/post/publish/content/init/`, { post_info: { ...postInfo, auto_add_music: true }, source_info: { source: "PULL_FROM_URL", photo_cover_index: 0, photo_images: post.mediaUrls.slice(0, 35) }, post_mode: "DIRECT_POST", media_type: "PHOTO" }, auth);
    } else throw new Error("TikTok needs a video or at least one picture");
    if (res?.error?.code && res.error.code !== "ok") throw new Error(`TikTok: ${res.error.message || res.error.code}`);
    return { externalId: String(res.data.publish_id) };
  },
};

const YT = "https://www.googleapis.com/youtube/v3";
export const youtube: ChannelAdapter = {
  sendMessage: noChat,
  async replyToComment(channel, commentId, text) {
    const res = await postJson(`${YT}/comments?part=snippet`, { snippet: { parentId: commentId, textOriginal: text } }, { Authorization: `Bearer ${await accessToken(channel)}` });
    return { externalId: res.id };
  },
  /** YouTube has no "hide": the comment is held for review, which takes it off the video. */
  async hideComment(channel, commentId, hidden) {
    await postJson(`${YT}/comments/setModerationStatus?id=${encodeURIComponent(commentId)}&moderationStatus=${hidden ? "heldForReview" : "published"}`, undefined, { Authorization: `Bearer ${await accessToken(channel)}` });
  },
  async deleteComment(channel, commentId) {
    await postJson(`${YT}/comments?id=${encodeURIComponent(commentId)}`, undefined, { Authorization: `Bearer ${await accessToken(channel)}` }, "DELETE");
  },
  async commentOnPost(channel, videoId, text) {
    const res = await postJson(`${YT}/commentThreads?part=snippet`, { snippet: { videoId, topLevelComment: { snippet: { textOriginal: text } } } }, { Authorization: `Bearer ${await accessToken(channel)}` });
    return { externalId: res.id };
  },
  /** Uploads the video from its link with a resumable upload. Vertical videos under 3 minutes show as Shorts. */
  async publishPost(channel, post) {
    if (!post.videoUrl) throw new Error("YouTube needs a video link");
    const src = await fetch(post.videoUrl, { signal: AbortSignal.timeout(120_000) });
    if (!src.ok) throw new Error(`Could not download the video (${src.status})`);
    const bytes = Buffer.from(await src.arrayBuffer());
    const text = withTags(post);
    const firstLine = text.split("\n").find((l) => l.trim()) ?? "Video";
    const init = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
      method: "POST",
      headers: { Authorization: `Bearer ${await accessToken(channel)}`, "content-type": "application/json", "X-Upload-Content-Length": String(bytes.length), "X-Upload-Content-Type": src.headers.get("content-type") ?? "video/mp4" },
      body: JSON.stringify({ snippet: { title: firstLine.slice(0, 100), description: text.slice(0, 5000), categoryId: "22" }, status: { privacyStatus: "public", selfDeclaredMadeForKids: false } }),
    });
    const location = init.headers.get("location");
    if (!init.ok || !location) throw new Error(`YouTube refused the upload (${init.status})`);
    const up = await fetch(location, { method: "PUT", headers: { "content-type": src.headers.get("content-type") ?? "video/mp4" }, body: bytes, signal: AbortSignal.timeout(300_000) });
    const video: any = await up.json().catch(() => ({}));
    if (!up.ok) throw new Error(`YouTube upload failed (${up.status})`);
    return { externalId: video.id, url: `https://youtu.be/${video.id}` };
  },
};
