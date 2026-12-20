"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Avatar, Chip } from "@/components/ui/chip";
import { askText } from "@/components/ui/confirm";
import { Checkbox, Form, Textarea } from "@/components/ui/form";
import { Icon } from "@/components/ui/icon";
import { LoadError } from "@/components/ui/loaded";
import { Empty, Overline, Page, PageHead, Skeleton } from "@/components/ui/page";
import { Tabs } from "@/components/ui/tabs";
import { UrlSearch } from "@/components/ui/url-search";
import { ChannelBadge } from "@/features/channels/platforms";
import { api, withQuery } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago, num } from "@/lib/format";
import { useUrlState } from "@/lib/hooks";
import { useAction, useApiPages } from "@/lib/query";
import { useSession } from "@/lib/session";
import { FilterSettings } from "./filter-settings";

type State = "NEW" | "REPLIED" | "REVIEW" | "HIDDEN";
interface Comment {
  id: string;
  name: string;
  text: string;
  lang: string | null;
  category: string | null;
  filterReason: string | null;
  state: State;
  reply: string | null;
  repliedBy: "AI" | "HUMAN" | "SYSTEM" | null;
  createdAt: string;
  post: { id: string; title: string; url: string | null; channel: { id: string; type: string; name: string } };
}
interface Feed {
  items: Comment[];
  nextCursor: string | null;
  counts: Record<string, number>;
  categories: { category: string; count: number }[];
  channels: { id: string; name: string; type: string; count: number }[];
}
type Act = "reply" | "ai" | "hide" | "unhide" | "lead";

const TABS = [
  ["all", "All"],
  ["review", "Needs review"],
  ["new", "Waiting"],
  ["replied", "Answered"],
  ["hidden", "Hidden"],
] as const;
const NOTHING: Record<string, string> = {
  review: "Nothing waits for you. Complaints and comments the AI is unsure about land here.",
  hidden: "Comments the filter hides (phone numbers, links, bad words, spam) land here so you can show one again.",
};

export function CommentsScreen() {
  const url = useUrlState();
  const { can } = useSession();
  const editable = can("comments", "edit");
  const state = url.get("s") || "all";
  const category = url.get("cat");
  const channelId = url.get("ch");
  const feed = useApiPages<Feed>(withQuery("/comments/feed", { state, category, channelId, q: url.get("q"), limit: 40 }), { param: "cursor", next: (p) => p.nextCursor, keep: true });
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [settings, setSettings] = useState(false);
  const top = feed.data?.pages[0];
  const items = feed.data?.pages.flatMap((p) => p.items);
  const chosen = items?.filter((k) => picked.has(k.id)) ?? [];
  const pick = (ids: string[], on: boolean) =>
    setPicked((s) => {
      const next = new Set(s);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });

  return (
    <Page wide>
      <PageHead
        title="Comments"
        actions={
          <Button size="sm" variant="quiet" icon="i-filter" aria-expanded={settings} onClick={() => setSettings(!settings)}>
            Filter settings
          </Button>
        }
      >
        Every comment from your Facebook pages, Instagram, TikTok and YouTube. The filter hides phone numbers, links, bad words and spam before anyone sees them, and the AI answers the rest.
      </PageHead>
      <Tabs label="Filter by state" value={state} items={TABS.map(([key, label]) => ({ key, label, count: top?.counts[key], href: url.href({ s: key === "all" ? null : key, cat: null }) }))} />
      <div className={cn("grid items-start gap-6 lg:grid-cols-[220px_minmax(0,1fr)] xl:gap-8", settings && "xl:grid-cols-[200px_minmax(0,1fr)_380px]")}>
        <aside aria-label="Filters" className="grid min-w-0 gap-4">
          <UrlSearch label="Search comments" placeholder="Words or names" />
          {top && (
            <>
              <Facet title="Pages and accounts">
                <FacetLink href={url.href({ ch: null })} on={!channelId} count={top.channels.reduce((n, c) => n + c.count, 0)}>
                  All pages
                </FacetLink>
                {top.channels.map((c) => (
                  <FacetLink key={c.id} href={url.href({ ch: c.id })} on={channelId === c.id} count={c.count}>
                    <ChannelBadge type={c.type} name={c.name} className="text-sm text-inherit" />
                  </FacetLink>
                ))}
              </Facet>
              {top.categories.length > 0 && (
                <Facet title="What it is about">
                  <FacetLink href={url.href({ cat: null })} on={!category}>
                    Everything
                  </FacetLink>
                  {top.categories.map((c) => (
                    <FacetLink key={c.category} href={url.href({ cat: c.category })} on={category === c.category} count={c.count}>
                      {c.category}
                    </FacetLink>
                  ))}
                </Facet>
              )}
            </>
          )}
        </aside>

        {settings && (
          <aside aria-label="Filter settings" className="min-w-0 rounded-card surface-desk p-5 max-xl:lg:col-span-2 max-xl:lg:row-start-1 xl:order-last">
            <FilterSettings onClose={() => setSettings(false)} />
          </aside>
        )}

        <section aria-label="Comments" className={cn("grid min-w-0 gap-3", feed.isPlaceholderData && "opacity-60")}>
          {chosen.length > 0 && editable && <BulkBar ids={chosen.map((k) => k.id)} clear={() => setPicked(new Set())} />}
          {!items && (feed.isError ? <LoadError error={feed.error} retry={() => void feed.refetch()} /> : <Skeleton lines={9} />)}
          {items?.length === 0 && <Empty title="No comments here">{NOTHING[state] ?? "Try another page or filter."}</Empty>}
          {items && items.length > 0 && (
            <>
              {editable && (
                <label className="flex min-h-9 items-center gap-2 text-sm text-muted">
                  <Checkbox label={`Select all ${items.length}`} checked={chosen.length === items.length} onChange={(e) => pick(items.map((k) => k.id), e.target.checked)} />
                  Select all {num(items.length)}
                </label>
              )}
              <ul className="grid gap-3">
                {items.map((k) => (
                  <CommentCard key={k.id} comment={k} editable={editable} picked={picked.has(k.id)} onPick={(on) => pick([k.id], on)} />
                ))}
              </ul>
              {feed.hasNextPage && (
                <Button size="sm" variant="quiet" className="justify-self-center" busy={feed.isFetchingNextPage} onClick={() => void feed.fetchNextPage()}>
                  Show more
                </Button>
              )}
            </>
          )}
        </section>
      </div>
    </Page>
  );
}

function Facet({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Overline>{title}</Overline>
      <ul className="flex gap-1 max-lg:overflow-x-auto max-lg:scrollbar-none lg:grid">{children}</ul>
    </div>
  );
}
function FacetLink({ href, on, count, children }: { href: string; on: boolean; count?: number; children: ReactNode }) {
  return (
    <li className="min-w-0 max-lg:shrink-0">
      <Link href={href} scroll={false} aria-current={on ? "true" : undefined} className="flex min-h-10 items-center justify-between gap-2 rounded-input px-2.5 text-sm text-ink-2 no-underline hover:bg-paper-2 aria-[current]:bg-paper-3 aria-[current]:font-medium aria-[current]:text-ink lg:min-h-8">
        <span className="min-w-0 truncate">{children}</span>
        {count !== undefined && <span className="fig text-xs text-muted">{num(count)}</span>}
      </Link>
    </li>
  );
}

function BulkBar({ ids, clear }: { ids: string[]; clear: () => void }) {
  const run = useAction((action: Act, text?: string) => api.post<{ ok: number; failed: number; errors: string[] }>("/comments/bulk", { ids, action, text }), {
    refresh: ["comments", "leads", "workspace"],
    done: (r) => (r.failed ? `${r.ok} done, ${r.failed} could not: ${r.errors[0]}` : `${r.ok} done.`),
  });
  const go = async (action: Act, text?: string) => {
    if (await run.run(action, text)) clear();
  };
  const reply = async () => {
    const text = await askText(`Reply to ${ids.length} comments`, "The same public reply goes under each one", { action: "Post replies" });
    if (text) void go("reply", text);
  };
  return (
    <div role="toolbar" aria-label="For the selected comments" className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-card bg-board px-4 py-2 text-sm text-board-type shadow-lift">
      <span className="mr-auto">
        <span className="fig">{ids.length}</span> selected
      </span>
      {(
        [
          ["ai", "Let the AI reply"],
          ["hide", "Hide"],
          ["unhide", "Show"],
          ["lead", "Mark as leads"],
        ] as const
      ).map(([action, label]) => (
        <Button key={action} size="sm" variant="board" busy={run.busyOn(action)} disabled={run.busy} onClick={() => go(action)}>
          {label}
        </Button>
      ))}
      <Button size="sm" variant="board" busy={run.busyOn("reply")} disabled={run.busy} onClick={reply}>
        Reply to all
      </Button>
      <Button size="sm" variant="board" onClick={clear}>
        Clear
      </Button>
    </div>
  );
}

const BY: Record<string, string> = { AI: "AI replied", HUMAN: "You replied", SYSTEM: "No reply needed" };
const DONE: Record<Act, string> = { reply: "Reply posted.", hide: "Comment hidden.", unhide: "Comment shown again.", ai: "The AI is replying.", lead: "Added to Leads." };

function CommentCard({ comment: k, editable, picked, onPick }: { comment: Comment; editable: boolean; picked: boolean; onPick: (on: boolean) => void }) {
  const [writing, setWriting] = useState(false);
  const act = useAction((action: Act, text?: string) => api.post(`/comments/${k.id}/${action}`, text ? { text } : {}), { refresh: ["comments", "leads", "workspace"], done: (_r, action) => DONE[action] });
  const hidden = k.state === "HIDDEN";
  return (
    <li className={cn("grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 rounded-card bg-cotton p-4 shadow-edge sm:grid-cols-[auto_auto_minmax(0,1fr)]", hidden && "bg-paper-2")}>
      {editable ? <Checkbox label={`Select the comment by ${k.name}`} checked={picked} onChange={(e) => onPick(e.target.checked)} className="mt-2" /> : <span />}
      <Avatar name={k.name} size="sm" className="max-sm:hidden" />
      <div className="grid min-w-0 gap-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <strong className="font-semibold">{k.name}</strong>
          <span className="text-xs text-muted">{ago(k.createdAt)}</span>
          <ChannelBadge type={k.post.channel.type} name={k.post.channel.name} />
          {k.category && <Chip>{k.category}</Chip>}
          {hidden && (
            <Chip tone="quiet" icon="i-eye-off">
              Hidden
            </Chip>
          )}
          {k.state === "REVIEW" && <Chip tone="warn">Needs you</Chip>}
          {k.state === "NEW" && <Chip>Waiting for the AI</Chip>}
        </div>
        <p className="flex items-center gap-1 text-xs text-muted">
          <span className="truncate">On “{k.post.title}”</span>
          {k.post.url && (
            <a href={k.post.url} target="_blank" rel="noopener" aria-label="Open the post" className="shrink-0">
              <Icon name="i-ext" size={12} />
            </a>
          )}
        </p>
        <p lang={k.lang ?? undefined} className={cn("text-sm wrap-anywhere whitespace-pre-wrap", hidden && "text-muted")}>
          {k.text}
        </p>
        {(k.filterReason || (k.repliedBy === "SYSTEM" && !k.reply)) && (
          <p className="flex items-center gap-1.5 text-xs text-muted">
            <Icon name={hidden ? "i-eye-off" : "i-filter"} size={12} />
            {k.filterReason ?? BY.SYSTEM}
          </p>
        )}
        {k.reply && (
          <div className="mt-1 border-l-2 border-rule-2 pl-3 text-sm wrap-anywhere whitespace-pre-wrap">
            <span className="block text-xs text-muted">{BY[k.repliedBy ?? ""] ?? "Replied"}</span>
            {k.reply}
          </div>
        )}
        {editable && !writing && (
          <div className="-ml-3 flex flex-wrap gap-1">
            {hidden ? (
              <Button size="sm" variant="plain" busy={act.busyOn("unhide")} onClick={() => act.run("unhide")}>
                Show again
              </Button>
            ) : (
              <>
                <Button size="sm" variant="plain" onClick={() => setWriting(true)}>
                  Reply
                </Button>
                {k.state !== "REPLIED" && (
                  <Button size="sm" variant="plain" busy={act.busyOn("ai")} onClick={() => act.run("ai")}>
                    Let the AI reply
                  </Button>
                )}
                <Button size="sm" variant="plain" busy={act.busyOn("hide")} onClick={() => act.run("hide")}>
                  Hide
                </Button>
              </>
            )}
            <Button size="sm" variant="plain" busy={act.busyOn("lead")} onClick={() => act.run("lead")}>
              Mark as lead
            </Button>
          </div>
        )}
        {writing && (
          <Form className="mt-1 gap-2" onSubmit={async (v) => v.text && (await act.run("reply", v.text)) !== undefined && setWriting(false)}>
            <Textarea name="text" rows={2} autoFocus required aria-label={`Reply to ${k.name}`} placeholder="Write a public reply" />
            <div className="flex gap-2">
              <Button type="submit" size="sm" busy={act.busy}>
                Post reply
              </Button>
              <Button size="sm" variant="plain" onClick={() => setWriting(false)}>
                Cancel
              </Button>
            </div>
          </Form>
        )}
      </div>
    </li>
  );
}
