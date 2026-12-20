"use client";

import Link from "next/link";
import { IconButton, TextButton } from "@/components/ui/button";
import { Loaded } from "@/components/ui/loaded";
import { Menu } from "@/components/ui/menu";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago } from "@/lib/format";
import { useAction, useApi } from "@/lib/query";
import { useSession } from "@/lib/session";

interface Notice {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export function NotificationsMenu() {
  const unread = useSession().workspace.badges.notifications;
  return (
    <Menu
      className="w-[min(360px,calc(100vw-24px))] p-0 max-sm:-right-12"
      trigger={(p) => (
        <span className="relative">
          <IconButton icon="i-bell" size={20} label={unread ? `Notifications, ${unread} unread` : "Notifications"} {...p} />
          {unread > 0 && (
            <span aria-hidden="true" className="pointer-events-none absolute top-1 right-0.5 min-w-4 rounded-full bg-board px-1 text-center font-mono text-[0.625rem] leading-4 text-board-type">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </span>
      )}
    >
      {(close) => <NoticeList close={close} />}
    </Menu>
  );
}

function NoticeList({ close }: { close: () => void }) {
  const list = useApi<{ items: Notice[]; unread: number }>("/notifications", { staleTime: 0 });
  const read = useAction((ids?: string[]) => api.post("/notifications/read", ids ? { ids } : {}), { refresh: ["notifications", "workspace"] });
  return (
    <section aria-label="Notifications">
      <header className="flex items-center justify-between gap-2 border-b border-rule px-4 py-3">
        <h2 className="text-base">Notifications</h2>
        {Boolean(list.data?.unread) && (
          <TextButton className="text-xs" disabled={read.busy} onClick={() => void read.run()}>
            Mark all as read
          </TextButton>
        )}
      </header>
      <div className="max-h-[min(440px,60dvh)] overflow-y-auto p-1">
        <Loaded query={list} skeleton={<p className="px-3 py-6 text-sm text-muted">Loading…</p>}>
          {({ items }) =>
            items.length ? (
              <ul className="grid gap-0.5">
                {items.map((n) => (
                  <li key={n.id}>
                    <NoticeRow
                      notice={n}
                      onOpen={() => {
                        if (!n.readAt) void read.run([n.id]);
                        if (n.link) close();
                      }}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-3 py-6 text-sm text-muted">Nothing yet. New orders, comments to review and chats that need you show up here.</p>
            )
          }
        </Loaded>
      </div>
    </section>
  );
}

function NoticeRow({ notice: n, onOpen }: { notice: Notice; onOpen: () => void }) {
  const look = "flex w-full gap-3 rounded-input px-3 py-2 no-underline hover:bg-paper-2";
  const body = (
    <>
      <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.readAt ? "bg-transparent" : "bg-accent-2")} />
      <span className="grid min-w-0 flex-1 gap-0.5 text-left">
        <span className={cn("text-sm", !n.readAt && "font-medium")}>{n.title}</span>
        {n.body && <span className="line-clamp-2 text-xs text-muted">{n.body}</span>}
        <span className="text-xs text-muted">{ago(n.createdAt)}</span>
      </span>
    </>
  );
  return n.link ? (
    <Link href={n.link.replace(/^\/?#?\//, "/")} className={look} onClick={onOpen}>
      {body}
    </Link>
  ) : (
    <button type="button" className={look} onClick={onOpen}>
      {body}
    </button>
  );
}
