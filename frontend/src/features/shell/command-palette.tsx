"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { statusLabel } from "@/features/orders/status";
import { withQuery } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useDebounced } from "@/lib/hooks";
import { allowedNav } from "@/lib/nav";
import { useApi } from "@/lib/query";
import { useSession } from "@/lib/session";
import type { ConversationRow, Order } from "@/lib/types";

interface Hit {
  key: string;
  label: string;
  hint: string;
  href: string;
}

/** Ctrl K: jump to a page, a customer's chat or an order. Searches everything on the server, not only what is loaded. */
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const { can } = useSession();
  const dialog = useRef<HTMLDialogElement>(null);
  const listId = useId();
  const [text, setText] = useState("");
  const [index, setIndex] = useState(0);
  const q = useDebounced(text.trim(), 180);
  const chats = useApi<{ items: ConversationRow[] }>(can("inbox") ? withQuery("/conversations", { q, limit: 5 }) : null, { keep: true });
  const orders = useApi<{ items: Order[] }>(can("orders") ? withQuery("/orders", { q, limit: 5 }) : null, { keep: true });

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);

  const typed = text.trim().toLowerCase();
  const pages: Hit[] = allowedNav(can)
    .flatMap((g) => g.items)
    .filter((i) => i.label.toLowerCase().includes(typed))
    .slice(0, typed ? 6 : 5)
    .map((i) => ({ key: `p-${i.key}`, label: i.label, hint: "Page", href: `/${i.key}` }));
  const hits: Hit[] = [
    ...pages,
    ...(chats.data?.items ?? []).map((c) => ({ key: `c-${c.id}`, label: c.name, hint: `Chat · ${c.page}`, href: `/messages/${c.id}` })),
    ...(orders.data?.items ?? []).map((o) => ({ key: `o-${o.id}`, label: `Order ${o.number}, ${o.customerName}`, hint: statusLabel(o.status), href: `/orders/${o.number}` })),
  ];
  const at = Math.min(index, Math.max(hits.length - 1, 0));
  const go = (hit?: Hit) => {
    if (!hit) return;
    router.push(hit.href);
    dialog.current?.close();
  };

  return (
    <dialog
      ref={dialog}
      aria-label="Jump to"
      className="mx-auto mt-[12vh] mb-auto w-[min(560px,calc(100vw-24px))] overflow-hidden rounded-card bg-cotton p-0 text-ink shadow-modal backdrop:bg-ink/30 open:animate-arrive"
      onClose={onClose}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      <input
        type="search"
        role="combobox"
        aria-expanded="true"
        aria-controls={listId}
        aria-activedescendant={hits[at] && `${listId}-${at}`}
        aria-label="Jump to a page, customer or order"
        placeholder="Jump to a page, customer or order"
        autoComplete="off"
        autoFocus
        value={text}
        className="min-h-13 w-full border-b border-rule bg-transparent px-4 text-base outline-none"
        onChange={(e) => {
          setText(e.target.value);
          setIndex(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setIndex(Math.max(0, Math.min(hits.length - 1, at + (e.key === "ArrowDown" ? 1 : -1))));
          } else if (e.key === "Enter") {
            e.preventDefault();
            go(hits[at]);
          }
        }}
      />
      <ul id={listId} role="listbox" aria-label="Results" className="max-h-[min(380px,60dvh)] overflow-y-auto p-1">
        {hits.map((h, i) => (
          <li key={h.key} id={`${listId}-${i}`} role="option" aria-selected={i === at}>
            <button type="button" tabIndex={-1} onClick={() => go(h)} onMouseMove={() => setIndex(i)} className={cn("flex min-h-11 w-full items-center justify-between gap-3 rounded-input px-3 text-left text-sm lg:min-h-10", i === at && "bg-paper-2")}>
              <span className="truncate">{h.label}</span>
              <span className="shrink-0 text-xs text-muted">{h.hint}</span>
            </button>
          </li>
        ))}
        {!hits.length && <li className="px-3 py-5 text-sm text-muted">{chats.isFetching || orders.isFetching ? "Looking…" : `Nothing matches “${text}”. Try a customer name, phone or order number.`}</li>}
      </ul>
    </dialog>
  );
}
