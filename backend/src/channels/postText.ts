import type { ChannelType } from "../generated/prisma/enums.ts";
import type { OutboundPost } from "./types.ts";

/** Handles tagged or invited on the post, without @, each once. */
export const tagsOf = (p: Pick<OutboundPost, "mentions" | "collaborators">) =>
  [...new Set([...(p.mentions ?? []), ...(p.collaborators ?? [])].map((m) => m.trim().replace(/^@/, "")).filter(Boolean))];

/** The caption with the tags, and optionally the link and the video link, added the way people write them. */
export function composeText(p: OutboundPost, o: { tags?: boolean; link?: boolean; videoLink?: boolean; caption?: string } = {}): string {
  let t = (o.caption ?? p.caption).trim();
  const tags = o.tags === false ? [] : tagsOf(p);
  if (tags.length) t += `\n\n${tags.map((m) => `@${m}`).join(" ")}`;
  if (o.link && p.link && !t.includes(p.link)) t += `\n${p.link}`;
  if (o.videoLink && p.videoUrl && !t.includes(p.videoUrl)) t += `\n${p.videoUrl}`;
  return t;
}

/** First line as the title (Reddit, Pinterest, YouTube), the rest as the body. */
export function splitTitle(caption: string, max: number): { title: string; body: string } {
  const lines = caption.trim().split(/\r?\n/);
  const i = lines.findIndex((l) => l.trim());
  const first = (lines[i] ?? "Post").trim();
  const title = [...first].length > max ? [...first].slice(0, max - 1).join("") + "…" : first;
  return { title, body: lines.slice(i + 1).join("\n").trim() };
}

const seg = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const URLS = /https?:\/\/\S+/g;

/** The text as the platform posts it, for the length check. */
export function textFor(type: ChannelType, p: OutboundPost, uploadsVideo: boolean): string {
  switch (type) {
    case "PINTEREST":
      return composeText(p, { caption: splitTitle(p.caption, 100).body || p.caption });
    case "REDDIT":
      return composeText(p, { caption: splitTitle(p.caption, 300).body });
    case "X":
    case "THREADS":
    case "MASTODON":
    case "BLUESKY":
    case "DISCORD":
      return composeText(p, { link: true, videoLink: !uploadsVideo });
    case "GOOGLE_BUSINESS":
      return composeText(p, { videoLink: true });
    default:
      return composeText(p);
  }
}

/** Length the way each platform counts it: X and Mastodon count every link as 23, Bluesky counts graphemes. */
export function measure(type: ChannelType, text: string): number {
  if (type === "X" || type === "MASTODON") return [...text.replace(URLS, "x".repeat(23))].length;
  if (type === "BLUESKY") return [...seg.segment(text)].length;
  return [...text].length;
}
