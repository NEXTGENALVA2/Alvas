"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Button, ButtonLink, TextButton } from "@/components/ui/button";
import { Avatar, Chip, ChipButton } from "@/components/ui/chip";
import { confirmAction } from "@/components/ui/confirm";
import { Check, Field, FieldRow, Form, Segmented, SelectField, Textarea, TextareaField, TextField } from "@/components/ui/form";
import { Icon } from "@/components/ui/icon";
import { Actions } from "@/components/ui/modal";
import { Alert } from "@/components/ui/page";
import { toast } from "@/components/ui/toast";
import { PlatformIcon, usePlatforms } from "@/features/channels/platforms";
import { useProducts } from "@/features/inventory/stock";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { isoDay, num, plural, stamp } from "@/lib/format";
import { useAction } from "@/lib/query";
import { useSession } from "@/lib/session";
import type { PostFormat, Product } from "@/lib/types";
import { bodyOf, collaboratorsOf, draftOf, droppedPictures, emptyDraft, firstLine, isOut, lengthOn, mentionsOf, nextSlot, POST_STATUS, postProblem, type BestTimes, type Draft, type PlannedPost, type PostChannel } from "./rules";

const FORMATS: readonly (readonly [PostFormat, string])[] = [
  ["post", "Post"],
  ["reel", "Reel or video"],
  ["story", "Story"],
];
const WHEN = [
  ["now", "Post now"],
  ["schedule", "Schedule"],
  ["draft", "Save draft"],
] as const;
const GO = { now: "Publish now", schedule: "Schedule", draft: "Save draft" };
const unique = (xs: string[]) => [...new Set(xs)];

/** Write one post for every page at once. Render it with a key per post, so it starts from that post. */
export function Composer({ post, channels, best, day, back }: { post: PlannedPost | null; channels: PostChannel[]; best: BestTimes | undefined; day: string; back: string }) {
  const router = useRouter();
  const { can, flag } = useSession();
  const { platforms } = usePlatforms();
  const products = useProducts().data ?? [];
  const [d, setDraft] = useState<Draft>(() => (post ? draftOf(post) : emptyDraft(channels, best, day)));
  const set = (changes: Partial<Draft>) => setDraft((old) => ({ ...old, ...changes }));

  const out = post !== null && isOut(post.status);
  const locked = out || !can("posts", "edit");
  const pages = channels.filter((c) => d.channelIds.includes(c.id));
  const problems = pages.flatMap((c) => {
    const problem = postProblem(c, d);
    return problem ? [{ channel: c, problem }] : [];
  });
  const product = products.find((p) => p.id === d.productId);

  const save = useAction(() => (post ? api.patch<PlannedPost>(`/posts/scheduled/${post.id}`, bodyOf(d)) : api.post<PlannedPost>("/posts/scheduled", bodyOf(d))), {
    refresh: ["posts"],
    done: (p) => (p.status === "PUBLISHED" ? "Posted on every page." : p.status === "SCHEDULED" ? `Scheduled for ${stamp(p.scheduledAt)}.` : p.status === "DRAFT" ? "Draft saved." : "Some pages did not take the post. Open it to see why."),
  });
  const submit = async () => {
    if (d.action !== "draft" && problems.length) return toast(`${problems[0].channel.name}: ${problems[0].problem}.`);
    const saved = await save.run();
    if (!saved) return;
    const month = isoDay(saved.publishedAt ?? saved.scheduledAt ?? new Date()).slice(0, 7);
    router.push(saved.status === "PUBLISHED" || saved.status === "SCHEDULED" ? `/posts?m=${month}` : `/posts/${saved.id}?m=${month}`, { scroll: false });
  };
  const retry = useAction(() => api.post<PlannedPost>(`/posts/scheduled/${post?.id}/publish`), { refresh: ["posts"], done: (p) => (p.status === "PUBLISHED" ? "Posted everywhere now." : "Still failing on some pages.") });
  const copy = useAction(() => api.post<PlannedPost>(`/posts/scheduled/${post?.id}/duplicate`), { refresh: ["posts"], done: "Copied as a new draft." });
  const remove = useAction(() => api.del(`/posts/scheduled/${post?.id}`), { refresh: ["posts"], done: "Removed." });
  // Each chosen page gets the caption in its own style and length: X 280, Bluesky 300, Pinterest 500 and so on.
  const fit = useAction(
    (caption: string = d.caption) =>
      api.post<{ perChannel: Record<string, string>; ai: boolean }>("/posts/caption/fit", { caption, channelIds: d.channelIds, link: d.link.trim() || null, hasMedia: d.mediaUrls.length > 0, language: /[\u0980-\u09FF]/.test(caption) ? "bn" : "en" }),
    { refresh: ["workspace"] },
  );
  const fitAll = async (caption?: string) => {
    if (!d.channelIds.length || !(caption ?? d.caption).trim()) return;
    const r = await fit.run(caption);
    if (!r) return;
    const n = Object.keys(r.perChannel).length;
    if (!n) return toast("The caption already fits every page.");
    set({ custom: true, perChannel: { ...d.perChannel, ...r.perChannel } });
    toast(`Made a version for ${plural(n, "page")}${r.ai ? "" : " (shortened; the AI was not used)"}. Check them below.`);
  };
  const names = (xs: PostChannel[]) => unique(xs.map((c) => c.platform)).join(", ");

  return (
    <div className="grid gap-4">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {post && <Chip tone={POST_STATUS[post.status][1]}>{POST_STATUS[post.status][0]}</Chip>}
          <h2 className="mt-1 text-lg wrap-anywhere">{post ? firstLine(post.caption) : "Write a post"}</h2>
        </div>
        <ButtonLink size="sm" variant="plain" href={back} scroll={false} className="max-lg:hidden">
          Close
        </ButtonLink>
      </header>
      {post && post.results.length > 0 && <Results results={post.results} channels={channels} />}
      <Form noValidate onSubmit={() => void submit()} className="gap-4">
        <fieldset disabled={locked} className="grid min-w-0 gap-4">
          <PagePicker channels={channels} picked={d.channelIds} onChange={(channelIds) => set({ channelIds })} />
          {!out && <Segmented label="Format" full small options={FORMATS} value={d.format} onChange={(format) => set({ format })} disabled={locked} />}
          {!locked && (
            <CaptionWriter
              products={products} productId={d.productId} onProduct={(productId) => set({ productId })} onPick={(caption, image) => {
                  set({ caption, ...(image && !d.mediaUrls.length ? { mediaUrls: [image] } : {}) });
                  void fitAll(caption);
                }}
              />
            )}
          <div className="grid gap-1.5">
            <TextareaField label="Caption" rows={6} maxLength={5000} readOnly={locked} value={d.caption} onChange={(e) => set({ caption: e.target.value })} placeholder="Write the post, or let the AI draft it above" />
            <Lengths pages={pages} draft={d} />
            {!locked && pages.length > 0 && d.caption.trim() && (
              <TextButton className="justify-self-start text-xs" disabled={fit.busy} onClick={() => void fitAll()}>
                {fit.busy ? "Fitting…" : "Fit the caption to each page"}
              </TextButton>
            )}
          </div>
          {(pages.length > 1 || d.custom) && (
            <Check checked={d.custom} onChange={(e) => set({ custom: e.target.checked })} help="Empty boxes use the caption above.">
              Change the caption for each page
            </Check>
          )}
          {d.custom &&
            pages.map((c) => (
              <TextareaField key={c.id} label={<PageName channel={c} />} rows={3} maxLength={5000} readOnly={locked} value={d.perChannel[c.id] ?? ""} onChange={(e) => set({ perChannel: { ...d.perChannel, [c.id]: e.target.value } })} placeholder="Same as the main caption" />
            ))}
          <Pictures urls={d.mediaUrls} onChange={(mediaUrls) => set({ mediaUrls })} product={product} locked={locked} notes={pages.map((c) => droppedPictures(c, d)).filter((x) => x !== null)} />
          <TextField
            label={d.format === "reel" || pages.some((c) => c.needs === "video") ? "Video link" : "Video link (optional)"}
            value={d.videoUrl}
            onChange={(e) => set({ videoUrl: e.target.value })}
            inputMode="url"
            placeholder="https://… .mp4"
            help={`A public .mp4 link. Reels, TikTok and YouTube Shorts need it.${pages.some((c) => !c.video) ? ` ${names(pages.filter((c) => !c.video))} get the link in the text instead.` : ""}`}
          />
          <TextField label="Link (optional)" value={d.link} onChange={(e) => set({ link: e.target.value })} inputMode="url" placeholder="https://your-shop.com/p/gan-65" />
          {problems.length > 0 && d.action !== "draft" && !out && (
            <Alert title={`${problems.length === 1 ? "One page" : `${problems.length} pages`} will not take this ${d.format}`}>
              <ul className="grid gap-1">
                {problems.map(({ channel, problem }) => (
                  <li key={channel.id}>
                    {channel.name}: {problem}.
                  </li>
                ))}
              </ul>
            </Alert>
          )}
          <details open={Boolean(d.collaborators || d.mentions || d.firstComment) || undefined} className="group rounded-card border border-rule-2 px-3">
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium">Collab, tags and first comment</summary>
            <div className="grid gap-3 pb-3">
              <TextField label="Collab with (Instagram, up to 3)" value={d.collaborators} onChange={(e) => set({ collaborators: e.target.value })} placeholder="@partnershop, @influencer" help={pages.some((c) => c.collab) ? "They get an invite. When they accept, the post shows on both profiles." : "Pick an Instagram account to use collabs. On Facebook, tag the page below instead."} />
              <TextField label="Tag pages or people" value={d.mentions} onChange={(e) => set({ mentions: e.target.value })} placeholder="@brandpage, @friend" help="Instagram tags them on the picture. Other platforms add them to the caption." />
              <TextareaField
                label="First comment"
                rows={2}
                value={d.firstComment}
                onChange={(e) => set({ firstComment: e.target.value })}
                placeholder="To order, message us or call 01XXXXXXXXX"
                help={pages.some((c) => c.firstComment) ? `Posted under the post right after it goes up (${names(pages.filter((c) => c.firstComment))}).` : `Only on ${platforms.filter((p) => p.post?.firstComment).map((p) => p.label).join(", ")}.`}
              />
            </div>
          </details>
          {!out && <Segmented label="When" full options={WHEN} value={d.action} onChange={(action) => set({ action })} disabled={locked} />}
          {!out && d.action === "schedule" && (
            <div className="grid gap-2">
              <TextField label="Date and time" type="datetime-local" required value={d.scheduledAt} onChange={(e) => set({ scheduledAt: e.target.value })} />
              <div className="flex flex-wrap gap-1.5">
                {best?.best.map((s) => (
                  <ChipButton key={s.label} icon="i-clock" onClick={() => set({ scheduledAt: nextSlot(s) })}>
                    {s.label}
                  </ChipButton>
                ))}
              </div>
            </div>
          )}
        </fieldset>
        <Preview draft={d} page={pages[0]?.name ?? "Your page"} at={d.action === "schedule" && !out ? stamp(d.scheduledAt) : out ? stamp(post.publishedAt) : "Just now"} />
        {can("posts", "edit") && (
          <Actions>
            {!out && (
              <Button type="submit" busy={save.busy} disabled={!d.caption.trim()}>
                {GO[d.action]}
              </Button>
            )}
            {post && (post.status === "FAILED" || post.status === "PARTIAL") && (
              <Button variant="quiet" busy={retry.busy} onClick={() => void retry.run()}>
                Try again
              </Button>
            )}
            {post && (
              <Button
                variant={out ? "quiet" : "plain"}
                icon="i-copy"
                busy={copy.busy}
                onClick={async () => {
                  const p = await copy.run();
                  if (p) router.push(`/posts/${p.id}`, { scroll: false });
                }}
              >
                {out ? "Post again" : "Duplicate"}
              </Button>
            )}
            {post && flag("delete") && (
              <Button
                variant="plain"
                icon="i-trash"
                className="text-error"
                onClick={async () => {
                  const ok = await confirmAction(post.publishedAt ? "Remove this post from the planner?" : "Delete this post?", { body: post.publishedAt ? "It stays on your pages." : undefined, action: post.publishedAt ? "Remove" : "Delete", danger: true });
                  if (ok && (await remove.run()) !== undefined) router.push(back, { scroll: false });
                }}
              >
                {out ? "Remove from planner" : "Delete"}
              </Button>
            )}
          </Actions>
        )}
      </Form>
    </div>
  );
}

function PageName({ channel: c }: { channel: PostChannel }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <PlatformIcon type={c.type} size={14} />
      <span className="truncate">{c.name}</span>
    </span>
  );
}

/** How the post went out on each page. */
function Results({ results, channels }: { results: PlannedPost["results"]; channels: PostChannel[] }) {
  return (
    <ul className="grid gap-1.5 text-sm">
      {results.map((r) => (
        <li key={r.channelId} className="flex items-start gap-2">
          <Icon name={r.ok ? "i-check" : "i-alert"} size={14} className={cn("mt-1", r.ok ? "text-success" : "text-error")} />
          <span className="min-w-0 wrap-anywhere">
            <strong className="font-medium">{channels.find((c) => c.id === r.channelId)?.name ?? "Removed page"}</strong>{" "}
            {r.ok ? (
              r.url ? (
                <a href={r.url} target="_blank" rel="noopener">
                  View
                </a>
              ) : (
                <span className="text-muted">posted</span>
              )
            ) : (
              <span className="text-error">{r.error}</span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

function PagePicker({ channels, picked, onChange }: { channels: PostChannel[]; picked: string[]; onChange: (ids: string[]) => void }) {
  const { platforms } = usePlatforms();
  const groups = platforms.filter((p) => p.post).map((p) => ({ platform: p, list: channels.filter((c) => c.type === p.type) })).filter((g) => g.list.length);
  return (
    <div className="grid gap-3">
      <p className="text-sm font-medium text-ink-2">
        Post to <span className="font-normal text-muted">({num(picked.length)} picked)</span>
      </p>
      {groups.map(({ platform, list }) => {
        const ids = list.filter((c) => c.canPost).map((c) => c.id);
        const all = ids.every((id) => picked.includes(id));
        return (
          <div key={platform.type} className="grid gap-1.5">
            <div className="flex items-center gap-1.5 text-xs text-muted">
              <PlatformIcon type={platform.type} size={14} />
              {platform.plural}
              {ids.length > 1 && (
                <TextButton className="ml-auto text-xs" onClick={() => onChange(all ? picked.filter((id) => !ids.includes(id)) : unique([...picked, ...ids]))}>
                  {all ? "None" : "All"}
                </TextButton>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {list.map((c) => (
                <Check key={c.id} className="max-w-full" disabled={!c.canPost} title={c.canPost ? undefined : (c.note ?? `Reconnect ${c.name} in Channels`)} checked={picked.includes(c.id)} onChange={(e) => onChange(e.target.checked ? [...picked, c.id] : picked.filter((id) => id !== c.id))}>
                  <span className="block truncate">{c.name}</span>
                  {!c.canPost && <span className="block text-xs text-muted">{c.note ?? "Reconnect it in Channels"}</span>}
                </Check>
              ))}
            </div>
          </div>
        );
      })}
      <Link href="/channels" className="justify-self-start text-sm">
        {groups.length ? "Add more pages and accounts" : "Connect a page to post on"}
      </Link>
    </div>
  );
}

/** Characters used on the pages with a tight limit. */
function Lengths({ pages, draft }: { pages: PostChannel[]; draft: Draft }) {
  const tight = pages.flatMap((c) => {
    const length = lengthOn(c, draft);
    return length && length.limit <= 5000 ? [{ c, ...length }] : [];
  });
  return (
    <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
      <span className="fig">{plural([...draft.caption].length, "character")}</span>
      {tight.map(({ c, used, limit }) => (
        <span key={c.id} title={c.name} className={cn("inline-flex items-center gap-1 tabular-nums", used > limit ? "font-medium text-error" : used > limit * 0.9 && "text-warn")}>
          <PlatformIcon type={c.type} size={12} />
          {num(used)} of {num(limit)}
        </span>
      ))}
    </p>
  );
}

const LANGUAGES = [
  ["bn", "বাংলা"],
  ["bn-Latn", "Banglish"],
  ["en", "English"],
] as const;
const TONES = [
  ["friendly", "Friendly"],
  ["offer", "Offer"],
  ["premium", "Premium"],
  ["short", "Short"],
] as const;

/** Asks the AI for a few captions to choose from. */
function CaptionWriter({ products, productId, onProduct, onPick }: { products: Product[]; productId: string; onProduct: (id: string) => void; onPick: (caption: string, image: string | null) => void }) {
  const [brief, setBrief] = useState("");
  const [language, setLanguage] = useState("bn");
  const [tone, setTone] = useState("friendly");
  const write = useAction((said?: string) => api.post<{ options: string[]; image: string | null }>("/posts/caption", { productId: productId || null, brief: (said ?? brief).trim() || null, language, tone }), { refresh: ["workspace"] });
  const [answer, setAnswer] = useState<{ options: string[]; image: string | null } | null>(null);
  const voice = useVoice(async (text) => {
    setBrief(text);
    setAnswer((await write.run(text)) ?? null);
  });
  return (
    <div className="grid gap-3 rounded-card bg-paper-2 p-3 shadow-groove">
      <SelectField label="About a product" value={productId} onChange={(e) => onProduct(e.target.value)} placeholder="None" options={products.filter((p) => p.active).map((p) => [p.id, p.name] as const)} />
      <div className="flex items-end gap-2">
        <TextField className="min-w-0 flex-1" label="What is it about?" value={brief} onChange={(e) => setBrief(e.target.value)} maxLength={500} placeholder="Eid offer, 10% off all chargers till Friday" />
        <Button variant={voice.recording ? "ink" : "quiet"} busy={voice.busy} onClick={() => void voice.toggle()} aria-pressed={voice.recording} title="Say what the post is about; the AI writes the captions">
          {voice.recording ? "■ Stop" : "🎤 Speak"}
        </Button>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <FieldRow className="min-w-0 flex-1 grid-cols-2">
          <SelectField label="Language" value={language} onChange={(e) => setLanguage(e.target.value)} options={LANGUAGES} />
          <SelectField label="Tone" value={tone} onChange={(e) => setTone(e.target.value)} options={TONES} />
        </FieldRow>
        <Button variant="quiet" icon="i-spark" busy={write.busy} disabled={!productId && !brief.trim()} onClick={async () => setAnswer((await write.run()) ?? null)}>
          Write
        </Button>
      </div>
      {answer && (
        <div className="grid gap-1.5" aria-live="polite">
          <p className="text-xs text-muted">Pick one. You can change it afterwards.</p>
          {answer.options.map((text) => (
            <button
              key={text}
              type="button"
              className="rounded-input bg-cotton p-3 text-left text-sm whitespace-pre-line shadow-edge transition-shadow hover:shadow-lift"
              onClick={() => {
                onPick(text, answer.image);
                setAnswer(null);
              }}
            >
              {text}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Pictures({ urls, onChange, product, locked, notes }: { urls: string[]; onChange: (urls: string[]) => void; product: Product | undefined; locked: boolean; notes: string[] }) {
  // Typed text is kept as it is; only finished lines count as pictures.
  const [text, setText] = useState(urls.join("\n"));
  const clean = (t: string) => unique(t.split("\n").map((x) => x.trim()).filter(Boolean)).slice(0, 10);
  const shown = clean(text).join("\n") === urls.join("\n") ? text : urls.join("\n");
  const [busy, setBusy] = useState(0);
  const [over, setOver] = useState(false);
  // Uploaded pictures are stored by Dakghor and resized for each platform when the post goes out.
  async function add(files: FileList | File[]) {
    const list = [...files].filter((f) => f.type.startsWith("image/")).slice(0, 10 - urls.length);
    if (!list.length) return toast(urls.length >= 10 ? "Up to 10 pictures." : "Pick JPG, PNG, WebP or GIF pictures.");
    setBusy(list.length);
    let next = urls;
    for (const f of list) {
      try {
        const m = await api.upload<{ url: string }>("/media", f);
        next = unique([...next, m.url]).slice(0, 10);
        onChange(next);
      } catch (e) {
        toast(`${f.name}: ${e instanceof Error ? e.message : "upload failed"}`);
      } finally {
        setBusy((n) => n - 1);
      }
    }
  }
  return (
    <Field label="Pictures" help={notes.length ? `${notes.join(". ")}.` : "Upload or drop pictures, or paste public https:// links. Up to 10. Each platform gets them in its own shape."}>
      {(p) => (
        <>
          {!locked && (
            <label
              className={cn("grid cursor-pointer place-items-center gap-1 rounded-input border border-dashed border-rule-2 px-3 py-4 text-center text-xs text-muted", over && "border-accent-2 bg-paper-3")}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setOver(false);
                void add(e.dataTransfer.files);
              }}
            >
              <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple className="sr-only" onChange={(e) => e.target.files && void add(e.target.files).then(() => (e.target.value = ""))} />
              <span className="font-medium text-ink">{busy ? `Uploading ${plural(busy, "picture")}…` : "Upload pictures"}</span>
              <span>or drop them here</span>
            </label>
          )}
          <Textarea
            {...p}
            rows={2}
            className="font-mono text-xs"
            readOnly={locked}
            value={shown}
            placeholder="One picture link per line"
            onChange={(e) => {
              setText(e.target.value);
              onChange(clean(e.target.value));
            }}
          />
          {product && product.images.length > 0 && !locked && (
            <TextButton className="justify-self-start text-xs" onClick={() => onChange(unique([...urls, ...product.images]).slice(0, 10))}>
              Use the pictures of {product.name}
            </TextButton>
          )}
          {urls.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {urls.map((u) => (
                // Pictures come from any address the shop types, so they cannot go through the image optimiser.
                <span key={u} className="relative">
                  <img src={u} alt="" className="size-14 rounded-input bg-paper-3 object-cover" />
                  {!locked && (
                    <button type="button" aria-label="Remove picture" className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full bg-ink text-[11px] text-paper" onClick={() => onChange(urls.filter((x) => x !== u))}>
                      ×
                    </button>
                  )}
                </span>
              ))}
            </div>
          )}
        </>
      )}
    </Field>
  );
}

function Preview({ draft: d, page, at }: { draft: Draft; page: string; at: ReactNode }) {
  const pictures = d.mediaUrls.slice(0, 4);
  const tags = [collaboratorsOf(d).length > 0 && `With ${collaboratorsOf(d).join(", ")}`, mentionsOf(d).length > 0 && `Tagged ${mentionsOf(d).join(", ")}`].filter(Boolean);
  return (
    <section aria-label="Preview" className="grid gap-3 overflow-hidden rounded-card bg-cotton pt-3 pb-3 shadow-edge">
      <div className="flex items-center gap-2 px-3">
        <Avatar name={page} size="sm" />
        <div className="min-w-0 text-sm">
          <p className="truncate font-medium">{page}</p>
          <p className="text-xs text-muted">{at}</p>
        </div>
      </div>
      <p className="px-3 text-sm whitespace-pre-line wrap-anywhere">{d.caption || <span className="text-muted">Your caption shows here.</span>}</p>
      {pictures.length > 0 ? (
        <div className={cn("grid gap-0.5", pictures.length > 1 && "grid-cols-2")}>
          {pictures.map((u, i) => (
            <img key={u} src={u} alt="" className={cn("aspect-square w-full bg-paper-3 object-cover", pictures.length === 3 && i === 0 && "col-span-2 aspect-[2/1]")} />
          ))}
        </div>
      ) : (
        d.videoUrl && (
          <div className="grid aspect-video place-items-center content-center gap-2 bg-board text-sm text-board-type">
            <Icon name="i-play" size={22} />
            {d.format === "reel" ? "Reel" : "Video"}
          </div>
        )
      )}
      {tags.length > 0 && <p className="px-3 text-xs text-muted">{tags.join(" · ")}</p>}
      {d.firstComment && (
        <p className="mx-3 rounded-input bg-paper-2 px-3 py-2 text-sm wrap-anywhere">
          <strong className="font-medium">{page}</strong> {d.firstComment}
        </p>
      )}
    </section>
  );
}

/** Records from the microphone and turns the speech into text on the server. */
function useVoice(onText: (text: string) => void | Promise<void>) {
  const [recorder, setRecorder] = useState<MediaRecorder | null>(null);
  const [busy, setBusy] = useState(false);
  async function toggle() {
    if (recorder) return recorder.stop();
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices) return toast("This browser cannot record. Type what the post is about instead.");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return toast("Allow the microphone for this site, then press Speak again.");
    }
    const rec = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    // Stops by itself after two minutes, so a forgotten recording does not run on.
    const limit = setTimeout(() => rec.state === "recording" && rec.stop(), 120_000);
    rec.onstop = async () => {
      clearTimeout(limit);
      stream.getTracks().forEach((t) => t.stop());
      setRecorder(null);
      const type = rec.mimeType || "audio/webm";
      const file = new File(chunks, `voice.${type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm"}`, { type });
      setBusy(true);
      try {
        const r = await api.upload<{ text: string; demo: boolean }>("/posts/caption/voice", file);
        if (r.demo) toast("Demo: no speech-to-text key is set, so a sample sentence was used.");
        await onText(r.text);
      } catch (e) {
        toast(e instanceof Error ? e.message : "Could not hear that. Try again.");
      } finally {
        setBusy(false);
      }
    };
    rec.start();
    setRecorder(rec);
  }
  return { recording: Boolean(recorder), busy, toggle };
}
