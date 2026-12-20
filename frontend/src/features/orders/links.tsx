"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { confirmAction } from "@/components/ui/confirm";
import { FieldRow, SearchInput, Select, SelectField, TextField } from "@/components/ui/form";
import { Icon } from "@/components/ui/icon";
import { Loaded } from "@/components/ui/loaded";
import { Modal } from "@/components/ui/modal";
import { Note, Overline, SectionHead, Skeleton } from "@/components/ui/page";
import { ChannelBadge } from "@/features/channels/platforms";
import { api, withQuery } from "@/lib/api";
import { ago, day, money } from "@/lib/format";
import { useDebounced } from "@/lib/hooks";
import { useAction, useApi } from "@/lib/query";
import type { ConversationRow, Order, OrderStatus, Via } from "@/lib/types";
import { isOver, LINK_REASONS, ORDER_DATA, STATUS_OPTIONS, StatusChip, statusLabel, viaLabel, ViaChip } from "./status";

/** An order as the chat's details panel shows it. */
interface LinkedOrder {
  id: string;
  number: number;
  status: OrderStatus;
  totalPaisa: number;
  customerName: string;
  createdAt: string;
  via: Via;
  items: string;
  reason?: string;
  reasonLabel?: string;
  note?: string | null;
  why?: string;
}
interface LinkedChat {
  id: string;
  name: string;
  channel: string;
  page: string;
  lastMessageAt: string;
  lastMessagePreview: string | null;
  reason?: string;
  reasonLabel?: string;
  note?: string | null;
  linkedAt?: string;
  main?: boolean;
  why?: string;
}
interface Links<T> {
  linked: T[];
  suggested: T[];
}

const card = "grid gap-1.5 rounded-card bg-cotton p-3 text-sm shadow-edge";
const orderLine = (o: LinkedOrder) => `${statusLabel(o.status)} · ${money(o.totalPaisa)} · ${day(o.createdAt)}${o.why ? ` · ${o.why}` : ""}`;

function PickRow({ children, onPick, busy }: { children: ReactNode; onPick: () => void; busy: boolean }) {
  return (
    <li className="flex items-center justify-between gap-3 rounded-card bg-cotton p-3 text-sm shadow-edge">
      <div className="grid min-w-0 gap-0.5">{children}</div>
      <Button size="sm" variant="quiet" busy={busy} onClick={onPick}>
        Attach
      </Button>
    </li>
  );
}

/* ---------- from the chat: which orders is it about? ---------- */

type Chat = Pick<ConversationRow, "id" | "name">;
const useAttachOrder = (chat: Chat) =>
  useAction((orderId: string, reason: string, note?: string) => api.post<{ order: { number: number } }>(`/conversations/${chat.id}/orders`, { orderId, reason, note }), { refresh: ORDER_DATA, done: (r) => `Order ${r.order.number} attached to this chat.` });

export function AttachOrderDialog({ chat, onClose }: { chat: Chat; onClose: () => void }) {
  const [reason, setReason] = useState("cancel");
  const [note, setNote] = useState("");
  const [text, setText] = useState("");
  const q = useDebounced(text.trim());
  const mine = useApi<Links<LinkedOrder>>(`/conversations/${chat.id}/orders`);
  const found = useApi<{ items: Order[] }>(q.length > 1 ? withQuery("/orders", { q, limit: 8 }) : null, { keep: true });
  const attach = useAttachOrder(chat);
  const row = (o: LinkedOrder) => (
    <PickRow key={o.id} busy={attach.busyOn(o.id)} onPick={async () => (await attach.run(o.id, reason, note.trim() || undefined)) && onClose()}>
      <span className="truncate">
        <strong className="fig">#{o.number}</strong> {o.customerName} <span className="text-muted">· {o.items}</span>
      </span>
      <span className="text-xs text-muted">{orderLine(o)}</span>
      <span>
        <ViaChip via={o.via} />
      </span>
    </PickRow>
  );
  return (
    <Modal title={`Attach an order to ${chat.name}'s chat`} size="lg" onClose={onClose}>
      <Note>Use this when the customer writes about an order they already placed, for example on the website, to cancel or change it. The order and this chat then show each other.</Note>
      <FieldRow>
        <SelectField label="Why is the customer writing?" options={LINK_REASONS} value={reason} onChange={(e) => setReason(e.target.value)} />
        <TextField label="Note" placeholder="Optional" value={note} onChange={(e) => setNote(e.target.value)} />
      </FieldRow>
      <Overline>Probably this customer&apos;s</Overline>
      <Loaded query={mine}>{(r) => (r.suggested.length ? <ul className="grid gap-2">{r.suggested.map(row)}</ul> : <p className="text-sm text-muted">No other orders from this customer or phone number. Search below.</p>)}</Loaded>
      <Overline>Find another order</Overline>
      <SearchInput label="Order number, phone or name" placeholder="Order number, phone or name" value={text} onChange={(e) => setText(e.target.value)} />
      {q.length > 1 && (
        <Loaded query={found} skeleton={<Skeleton lines={2} />}>
          {(r) => (r.items.length ? <ul className="grid gap-2">{r.items.map((o) => row({ ...o, items: o.items.map((i) => i.name).join(", ") }))}</ul> : <p className="text-sm text-muted">No order matches “{q}”.</p>)}
        </Loaded>
      )}
    </Modal>
  );
}

/** The orders section in a chat's details panel. */
export function ChatOrders({ chat, editable, onNew }: { chat: Chat; editable: boolean; onNew: () => void }) {
  const orders = useApi<Links<LinkedOrder>>(`/conversations/${chat.id}/orders`);
  const [attaching, setAttaching] = useState(false);
  const attach = useAttachOrder(chat);
  const status = useAction((id: string, to: OrderStatus, note: string) => api.patch(`/orders/${id}/status`, { status: to, note }), { refresh: ORDER_DATA, done: (_r, _id, to) => `Order is now ${statusLabel(to).toLowerCase()}.` });
  const detach = useAction((id: string) => api.del(`/conversations/${chat.id}/orders/${id}`), { refresh: ORDER_DATA, done: "Detached." });
  return (
    <section className="grid gap-3">
      <SectionHead
        title="Orders"
        as="h3"
        actions={
          editable && (
            <>
              <Button size="sm" variant="plain" icon="i-link" onClick={() => setAttaching(true)}>
                Attach
              </Button>
              <Button size="sm" variant="quiet" icon="i-plus" onClick={onNew}>
                New
              </Button>
            </>
          )
        }
      />
      <Loaded query={orders}>
        {(r) => (
          <>
            {!r.linked.length && <p className="text-sm text-muted">No order attached yet. Place one with New, or attach an order the customer made on the website.</p>}
            {r.linked.length > 0 && (
              <ul className="grid gap-2">
                {r.linked.map((o) => (
                  <li key={o.id} className={card}>
                    <div className="flex items-center gap-2">
                      <Link href={`/orders/${o.number}`} className="fig font-medium">
                        #{o.number}
                      </Link>
                      <StatusChip status={o.status} />
                      <span className="fig ml-auto">{money(o.totalPaisa)}</span>
                    </div>
                    <p>{o.items}</p>
                    <p className="flex items-start gap-1 text-xs text-muted">
                      <Icon name={o.reason === "placed" ? "i-check" : "i-link"} size={12} className="mt-0.5" />
                      <span>
                        {o.reasonLabel}
                        {o.via !== "chat" && ` · came from ${viaLabel(o.via).toLowerCase()}`}
                        {o.note && ` · ${o.note}`}
                      </span>
                    </p>
                    {editable && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Select small className="w-auto" aria-label={`Status of order ${o.number}`} value={o.status} disabled={status.busyOn(o.id)} options={STATUS_OPTIONS} onChange={(e) => status.run(o.id, e.target.value as OrderStatus, `Changed from ${chat.name}'s chat`)} />
                        {o.reason === "cancel" && !isOver(o.status) && (
                          <Button size="sm" variant="danger" busy={status.busyOn(o.id)} onClick={async () => (await confirmAction(`Cancel order ${o.number}?`, { body: "Its items go back into stock.", action: "Cancel the order", danger: true })) && status.run(o.id, "CANCELLED", "Customer asked to cancel in chat")}>
                            Cancel order
                          </Button>
                        )}
                        <Button size="sm" variant="plain" busy={detach.busyOn(o.id)} onClick={async () => (await confirmAction("Detach this order from the chat?", { body: "The order itself stays.", action: "Detach" })) && detach.run(o.id)}>
                          Detach
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {editable && r.suggested.length > 0 && (
              <>
                <Overline>Not attached, same customer</Overline>
                <ul className="grid gap-2">
                  {r.suggested.slice(0, 3).map((o) => (
                    <SuggestedOrder key={o.id} order={o} busy={attach.busyOn(o.id)} onAttach={(reason) => attach.run(o.id, reason)} />
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </Loaded>
      {attaching && <AttachOrderDialog chat={chat} onClose={() => setAttaching(false)} />}
    </section>
  );
}

function SuggestedOrder({ order: o, busy, onAttach }: { order: LinkedOrder; busy: boolean; onAttach: (reason: string) => void }) {
  const [reason, setReason] = useState("other");
  return (
    <li className={card}>
      <div className="flex items-center gap-2">
        <span className="fig font-medium">#{o.number}</span>
        <span className="text-xs text-muted">
          {statusLabel(o.status)} · {day(o.createdAt)}
        </span>
        <span className="fig ml-auto">{money(o.totalPaisa)}</span>
      </div>
      <p>
        {o.items} <ViaChip via={o.via} />
      </p>
      <div className="flex gap-1.5">
        <Select small className="min-w-0 flex-1" aria-label="Why is the customer writing" options={LINK_REASONS} value={reason} onChange={(e) => setReason(e.target.value)} />
        <Button size="sm" variant="quiet" busy={busy} onClick={() => onAttach(reason)}>
          Attach
        </Button>
      </div>
    </li>
  );
}

/* ---------- from the order: which chats are about it? ---------- */

const useAttachChat = (order: Pick<Order, "id" | "number">) =>
  useAction((conversationId: string, reason: string, note?: string) => api.post(`/orders/${order.id}/chats`, { conversationId, reason, note }), { refresh: ORDER_DATA, done: `Chat attached to order ${order.number}.` });

export function AttachChatDialog({ order, onClose }: { order: Order; onClose: () => void }) {
  const [reason, setReason] = useState(order.via === "chat" && !order.links.length ? "placed" : "other");
  const [note, setNote] = useState("");
  const [text, setText] = useState("");
  const q = useDebounced(text.trim());
  const mine = useApi<Links<LinkedChat>>(`/orders/${order.id}/chats`);
  const found = useApi<{ items: ConversationRow[] }>(q.length > 1 ? withQuery("/conversations", { q, limit: 8 }) : null, { keep: true });
  const attach = useAttachChat(order);
  const row = (c: LinkedChat) => (
    <PickRow key={c.id} busy={attach.busyOn(c.id)} onPick={async () => (await attach.run(c.id, reason, note.trim() || undefined)) !== undefined && onClose()}>
      <span className="flex min-w-0 items-center gap-2">
        <strong className="truncate font-medium">{c.name}</strong>
        <ChannelBadge type={c.channel} name={c.page} />
      </span>
      <span className="truncate text-xs text-muted">
        {c.lastMessagePreview} · {ago(c.lastMessageAt)}
        {c.why ? ` · ${c.why}` : ""}
      </span>
    </PickRow>
  );
  return (
    <Modal title={`Attach a chat to order ${order.number}`} size="lg" onClose={onClose}>
      <Note>The customer wrote about this order in a chat (to cancel, change or ask about delivery). Attach it so the whole story stays with the order.</Note>
      <FieldRow>
        <SelectField label="What is the chat about?" options={LINK_REASONS} value={reason} onChange={(e) => setReason(e.target.value)} />
        <TextField label="Note" placeholder="Optional" value={note} onChange={(e) => setNote(e.target.value)} />
      </FieldRow>
      <Overline>Chats with this customer</Overline>
      <Loaded query={mine}>{(r) => (r.suggested.length ? <ul className="grid gap-2">{r.suggested.map(row)}</ul> : <p className="text-sm text-muted">No other chat with this customer or phone number. Search below.</p>)}</Loaded>
      <Overline>Find another chat</Overline>
      <SearchInput label="Name, phone or words from the chat" placeholder="Name, phone or words from the chat" value={text} onChange={(e) => setText(e.target.value)} />
      {q.length > 1 && (
        <Loaded query={found} skeleton={<Skeleton lines={2} />}>
          {(r) => (r.items.length ? <ul className="grid gap-2">{r.items.map(row)}</ul> : <p className="text-sm text-muted">No chat matches “{q}”.</p>)}
        </Loaded>
      )}
    </Modal>
  );
}

/** The chats section in an order's side panel. */
export function OrderChats({ order, editable }: { order: Order; editable: boolean }) {
  const chats = useApi<Links<LinkedChat>>(`/orders/${order.id}/chats`);
  const [attaching, setAttaching] = useState(false);
  const attach = useAttachChat(order);
  const detach = useAction((id: string) => api.del(`/orders/${order.id}/chats/${id}`), { refresh: ORDER_DATA, done: "Detached." });
  return (
    <section className="grid gap-2">
      <SectionHead
        title="Chats about this order"
        as="h3"
        actions={
          editable && (
            <Button size="sm" variant="plain" icon="i-link" onClick={() => setAttaching(true)}>
              Attach a chat
            </Button>
          )
        }
      />
      <Loaded query={chats}>
        {(r) => (
          <>
            {!r.linked.length && <p className="text-sm text-muted">{order.via === "chat" ? "This order was marked as a chat order, but no chat is attached." : "No chat attached. If the customer messages about this order, attach the chat here or from the inbox."}</p>}
            {r.linked.length > 0 && (
              <ul className="grid gap-2">
                {r.linked.map((c) => (
                  <li key={c.id} className={card}>
                    <div className="flex items-center gap-2">
                      <Link href={`/messages/${c.id}`} className="truncate font-medium">
                        {c.name}
                      </Link>
                      <ChannelBadge type={c.channel} name={c.page} />
                      {c.main && (
                        <Chip tone="quiet" title="Payment links and updates go here" className="ml-auto">
                          Main chat
                        </Chip>
                      )}
                    </div>
                    <p className="text-xs text-muted">
                      {c.reasonLabel} · {day(c.linkedAt)}
                      {c.note && ` · ${c.note}`}
                    </p>
                    {c.lastMessagePreview && <p className="truncate text-xs text-muted">{c.lastMessagePreview}</p>}
                    <div className="flex gap-1.5">
                      <ButtonLink size="sm" variant="quiet" href={`/messages/${c.id}`}>
                        Open chat
                      </ButtonLink>
                      {editable && (
                        <Button size="sm" variant="plain" busy={detach.busyOn(c.id)} onClick={async () => (await confirmAction("Detach this chat from the order?", { body: "The chat itself stays.", action: "Detach" })) && detach.run(c.id)}>
                          Detach
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {editable && r.suggested.length > 0 && (
              <>
                <Overline>Same customer, not attached</Overline>
                <ul className="grid gap-2">
                  {r.suggested.slice(0, 3).map((c) => (
                    <SuggestedChat key={c.id} chat={c} busy={attach.busyOn(c.id)} onAttach={(reason) => attach.run(c.id, reason)} />
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </Loaded>
      {attaching && <AttachChatDialog order={order} onClose={() => setAttaching(false)} />}
    </section>
  );
}

function SuggestedChat({ chat: c, busy, onAttach }: { chat: LinkedChat; busy: boolean; onAttach: (reason: string) => void }) {
  const [reason, setReason] = useState("other");
  return (
    <li className={card}>
      <div className="flex items-center gap-2">
        <strong className="truncate font-medium">{c.name}</strong>
        <ChannelBadge type={c.channel} name={c.page} />
        <span className="ml-auto text-xs whitespace-nowrap text-muted">{ago(c.lastMessageAt)}</span>
      </div>
      <div className="flex gap-1.5">
        <Select small className="min-w-0 flex-1" aria-label="What is it about" options={LINK_REASONS} value={reason} onChange={(e) => setReason(e.target.value)} />
        <Button size="sm" variant="quiet" busy={busy} onClick={() => onAttach(reason)}>
          Attach
        </Button>
      </div>
    </li>
  );
}
