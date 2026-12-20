"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Button, ButtonLink, IconButton } from "@/components/ui/button";
import { Avatar, Chip, Count } from "@/components/ui/chip";
import { Select } from "@/components/ui/form";
import { Icon } from "@/components/ui/icon";
import { LoadError } from "@/components/ui/loaded";
import { Alert, Empty, Skeleton } from "@/components/ui/page";
import { Tabs } from "@/components/ui/tabs";
import { UrlSearch } from "@/components/ui/url-search";
import { PlatformIcon, useChannels, usePlatforms } from "@/features/channels/platforms";
import { withQuery } from "@/lib/api";
import { cn } from "@/lib/cn";
import { num, shortTime } from "@/lib/format";
import { useUrlState } from "@/lib/hooks";
import { useApiPages } from "@/lib/query";
import { useSession } from "@/lib/session";
import type { ConversationRow } from "@/lib/types";
import { ChatTag, STAGES, stageLabel, useTags } from "./tags";

interface ChatPage {
  items: ConversationRow[];
  nextCursor: string | null;
  counts: { all: number; unread: number; awaiting: number; orders: number };
}
const FILTERS = [
  ["all", "All"],
  ["unread", "Unread"],
  ["awaiting", "Waiting"],
  ["orders", "Orders"],
] as const;

/** The chats for the filters in the address bar. */
export function useChatList() {
  const url = useUrlState();
  const filter = FILTERS.find(([k]) => k === url.get("f"))?.[0] ?? "all";
  const path = withQuery("/conversations", { filter, q: url.get("q"), channelId: url.get("page"), label: url.get("stage"), tag: url.get("tag"), limit: 40 });
  const query = useApiPages<ChatPage>(path, { param: "cursor", next: (p) => p.nextCursor, keep: true });
  return { query, filter, url, chats: query.data?.pages.flatMap((p) => p.items) };
}

/** Messages: the list on the left stays in place while the chat beside it changes with the address. */
export function InboxScreen({ children }: { children: ReactNode }) {
  const { id } = useParams<{ id?: string }>();
  return (
    <div className="grid h-full min-h-0 lg:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[344px_minmax(0,1fr)]">
      <ChatList current={id} />
      <div className={cn("min-h-0 min-w-0", !id && "max-lg:hidden")}>{children}</div>
    </div>
  );
}

function ChatList({ current }: { current?: string }) {
  const { query, filter, url, chats } = useChatList();
  const channels = useChannels();
  const { labelOf } = usePlatforms();
  const tags = useTags();
  const counts = query.data?.pages[0]?.counts;
  const filtered = Boolean(url.get("q") || url.get("page") || url.get("stage") || url.get("tag") || filter !== "all");
  const open = current ?? chats?.[0]?.id;
  const base = current ? `/messages/${current}` : "/messages";
  return (
    <section aria-label="Conversations" className={cn("flex min-h-0 min-w-0 flex-col border-r border-rule bg-paper", current && "max-lg:hidden")}>
      <div className="grid gap-3 px-4 pt-4 pb-2">
        <div className="flex items-baseline justify-between gap-2">
          <h1 className="text-xl">Messages</h1>
          <span className="text-xs text-muted">
            <span className="fig">{num(counts?.unread)}</span> unread
          </span>
        </div>
        <UrlSearch label="Search conversations" placeholder="Search by name, phone or message" />
        <Tabs label="Filter conversations" value={filter} items={FILTERS.map(([key, label]) => ({ key, label, count: key === "unread" || key === "awaiting" ? counts?.[key] : undefined, href: url.href({ f: key === "all" ? null : key, v: null }, base) }))} />
        <div className="grid grid-cols-3 gap-1.5">
          <Select small aria-label="Page or number" placeholder="All pages" value={url.get("page")} onChange={(e) => url.set({ page: e.target.value })} options={channels.data?.map((c) => [c.id, `${labelOf(c.type)}: ${c.name}`])} />
          <Select small aria-label="Stage" placeholder="Any stage" value={url.get("stage")} onChange={(e) => url.set({ stage: e.target.value })} options={STAGES} />
          <Select small aria-label="Tag" placeholder="Any tag" value={url.get("tag")} onChange={(e) => url.set({ tag: e.target.value })} options={tags.data?.map((t) => [t.name, t.name])} />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-4">
        <ReconnectAlert />
        {!chats && query.isError && <LoadError error={query.error} retry={() => void query.refetch()} />}
        {!chats && !query.isError && (
          <div className="grid gap-6 px-2 pt-3" role="status" aria-label="Loading conversations">
            {Array.from({ length: 7 }, (_, i) => (
              <div key={i} className="grid grid-cols-[40px_minmax(0,1fr)] gap-3">
                <span className="size-10 animate-shimmer rounded-full bg-paper-3" />
                <Skeleton lines={2} />
              </div>
            ))}
          </div>
        )}
        {chats && (
          <ul className={cn("grid gap-0.5", query.isPlaceholderData && "opacity-60")}>
            {chats.map((c) => (
              <ChatRow key={c.id} chat={c} current={open === c.id} href={url.href({ v: null }, `/messages/${c.id}`)} />
            ))}
          </ul>
        )}
        {chats?.length === 0 && (
          <Empty
            className="px-3"
            title={filtered ? "No conversations match" : "No conversations yet"}
            action={
              filtered ? (
                <ButtonLink size="sm" variant="quiet" href="/messages">
                  Clear the filters
                </ButtonLink>
              ) : (
                <ButtonLink size="sm" variant="quiet" href="/channels">
                  Connect a channel
                </ButtonLink>
              )
            }
          >
            {filtered ? "Nothing fits these filters. Clear them to see every conversation." : "Messages from every page and number you connect land here."}
          </Empty>
        )}
        {query.hasNextPage && (
          <div className="grid justify-items-center pt-3">
            <Button size="sm" variant="quiet" busy={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
              Show more
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

function ChatRow({ chat: c, current, href }: { chat: ConversationRow; current: boolean; href: string }) {
  // "Order placed" is already shown as the stage.
  const tags = c.tags.filter((t) => !(t === "Order placed" && c.label === "ORDER"));
  return (
    <li>
      <Link
        href={href}
        scroll={false}
        aria-current={current ? "true" : undefined}
        className="grid grid-cols-[40px_minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 rounded-card px-2 py-3 no-underline transition-colors hover:bg-paper-2 aria-[current]:bg-cotton aria-[current]:shadow-stock"
      >
        <Avatar name={c.name} className="row-span-3" />
        <span className={cn("truncate text-sm", c.unread ? "font-semibold" : "font-medium")}>{c.name}</span>
        <time dateTime={c.lastMessageAt} className="text-xs text-muted">
          {shortTime(c.lastMessageAt)}
        </time>
        <span className={cn("col-span-2 col-start-2 truncate text-sm", c.unread ? "text-ink-2" : "text-muted")}>{c.lastMessagePreview || "No messages yet"}</span>
        <span className="col-span-2 col-start-2 mt-1 flex flex-wrap items-center gap-1.5">
          <PlatformIcon type={c.channel} size={14} />
          <Chip className="min-h-5 px-1.5 text-2xs">{stageLabel(c.label)}</Chip>
          {tags.slice(0, 2).map((t) => (
            <ChatTag key={t} name={t} />
          ))}
          {tags.length > 2 && <span className="text-2xs text-muted">+{tags.length - 2}</span>}
          {c.awaiting && (
            <span className="inline-flex items-center gap-1 text-2xs font-medium text-accent-2">
              <Icon name="i-clock" size={12} />
              Waiting for you
            </span>
          )}
          {c.unread > 0 && <Count n={c.unread} label={`${c.unread} unread`} className="ml-auto" />}
        </span>
      </Link>
    </li>
  );
}

/** A platform signed the shop out (its token expired or was taken back). */
function ReconnectAlert() {
  const { can } = useSession();
  const channels = useChannels();
  const { labelOf } = usePlatforms();
  const [hidden, setHidden] = useState(false);
  const lost = channels.data?.filter((c) => c.status === "NEEDS_RECONNECT") ?? [];
  if (!lost.length || hidden) return null;
  const names = lost.map((c) => `${labelOf(c.type)} ${c.name}`);
  return (
    <div className="relative mb-2">
      <Alert
        className="pr-10"
        title={lost.length === 1 ? `${names[0]} needs reconnecting` : `${lost.length} channels need reconnecting`}
        actions={
          can("channels", "edit") && (
            <ButtonLink size="sm" variant="quiet" href="/channels">
              Reconnect
            </ButtonLink>
          )
        }
      >
        {lost.length === 1 ? "The platform asked us to sign in again." : `${names.join(", ")}.`} New messages and posts there wait until you reconnect.
      </Alert>
      <IconButton icon="i-x" size={14} label="Hide this until the next reload" className="absolute top-1 right-1" onClick={() => setHidden(true)} />
    </div>
  );
}
