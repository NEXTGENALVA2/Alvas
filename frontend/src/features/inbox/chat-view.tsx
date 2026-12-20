"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button, IconButton } from "@/components/ui/button";
import { Avatar, ChipButton } from "@/components/ui/chip";
import { Switch } from "@/components/ui/form";
import { Icon } from "@/components/ui/icon";
import { LoadError } from "@/components/ui/loaded";
import { Empty, Skeleton } from "@/components/ui/page";
import { toast } from "@/components/ui/toast";
import { useDial } from "@/features/calls/use-dial";
import { ChannelBadge } from "@/features/channels/platforms";
import { AttachOrderDialog } from "@/features/orders/links";
import { NewOrderDialog } from "@/features/orders/new-order-dialog";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useMediaQuery, useNow, useStored, useUrlState } from "@/lib/hooks";
import { useAction, useApi, useApiPages, useCache } from "@/lib/query";
import { useSession } from "@/lib/session";
import type { Conversation, Members, Message } from "@/lib/types";
import { ChatDetails } from "./chat-details";
import { useChatList } from "./inbox-screen";
import { AiTyping, MessageList, SendingMessage } from "./messages";
import { SimulateDialog } from "./simulate-dialog";
import { TagDialog } from "./tags";

interface MessagePage {
  items: Message[];
  olderCursor: string | null;
  transcriber: string;
}

/** Nothing picked: on a big screen the newest chat opens by itself, on a phone only the list shows. */
export function NewestChat() {
  const { chats } = useChatList();
  const wide = useMediaQuery("(min-width: 60rem)");
  if (!wide || !chats) return null;
  if (chats[0]) return <ChatView key={chats[0].id} id={chats[0].id} />;
  return (
    <div className="grid h-full place-items-center surface-desk">
      <Empty title="Pick a conversation">Messages from every channel land in the list on the left.</Empty>
    </div>
  );
}

export function ChatView({ id }: { id: string }) {
  const chat = useApi<Conversation>(`/conversations/${id}`);
  if (chat.data) return <Chat chat={chat.data} />;
  return (
    <div className="h-full surface-desk p-6">
      {chat.isError ? <LoadError error={chat.error} retry={() => void chat.refetch()} /> : <Skeleton lines={5} className="max-w-sm" />}
    </div>
  );
}

type Dialog = "order" | "attach" | "tags" | "simulate" | null;

function Chat({ chat: c }: { chat: Conversation }) {
  const { can } = useSession();
  const url = useUrlState();
  const dial = useDial();
  const cache = useCache();
  const editable = can("inbox", "edit");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [panel, setPanel] = useStored("dk_details", "");
  const phone = useMediaQuery("(max-width: 59.99rem)");
  const roomy = useMediaQuery("(min-width: 84rem)");
  const members = useApi<Members>("/workspace/members", { staleTime: 5 * 60_000 });
  const pages = useApiPages<MessagePage>(`/conversations/${c.id}/messages?limit=50`, { param: "before", next: (p) => p.olderCursor });
  const messages = pages.data?.pages.toReversed().flatMap((p) => p.items);
  const onPhoneDetails = url.get("v") === "details";
  const showDetails = phone ? onPhoneDetails : panel === "shown" || (panel === "" && roomy);

  // Opening a chat marks it as read, also when a message arrives while it is open.
  useEffect(() => {
    if (c.unread > 0) void api.post(`/conversations/${c.id}/read`).catch(() => undefined);
  }, [c.id, c.unread]);

  const setAi = useAction((on: boolean) => api.patch(`/conversations/${c.id}`, { aiActive: on }), { refresh: ["conversations"], done: (_r, on) => (on ? `AI is answering ${c.name} again.` : `AI paused for ${c.name}.`) });
  const lead = useAction(() => api.post<{ created: boolean }>(`/conversations/${c.id}/lead`), { refresh: ["conversations", "leads"], done: (r) => (r.created ? `${c.name} added to Leads as New.` : `${c.name} is already in Leads.`) });

  // What was just sent, until the refreshed chat contains it.
  const [sending, setSending] = useState<{ key: string; text: string }[]>([]);
  const send = async (text: string) => {
    const key = crypto.randomUUID();
    setSending((s) => [...s, { key, text }]);
    try {
      const r = await api.post<{ aiPaused: boolean }>(`/conversations/${c.id}/messages`, { text, idempotencyKey: key });
      if (r.aiPaused) toast("AI paused here while you handle this chat.", () => void setAi.run(true));
      await cache.refresh("conversations");
      return true;
    } catch (err) {
      toast(err instanceof Error ? err.message : "The message was not sent.");
      return false;
    } finally {
      setSending((s) => s.filter((x) => x.key !== key));
    }
  };

  const last = messages?.at(-1);
  const waitsForAi = c.ai && last?.from === "customer";
  const now = useNow(2000, waitsForAi);
  const typing = waitsForAi && now - Date.parse(last.createdAt) < 20_000;
  const closed = Boolean(c.window?.closed);

  const toggleDetails = () => {
    if (phone) url.set({ v: onPhoneDetails ? null : "details" });
    else setPanel(showDetails ? "hidden" : "shown");
  };

  return (
    <div className={cn("grid h-full min-h-0 grid-cols-[minmax(0,1fr)]", showDetails && "lg:grid-cols-[minmax(0,1fr)_320px]")}>
      <section aria-label={`Conversation with ${c.name}`} className={cn("flex min-h-0 min-w-0 flex-col surface-desk", phone && onPhoneDetails && "hidden")}>
        <header className="flex items-center gap-2 border-b border-rule bg-paper px-2 py-2 lg:gap-3 lg:px-5 lg:py-3">
          <Link href={url.href({ v: null }, "/messages")} aria-label="Back to conversations" className="grid size-11 shrink-0 place-items-center rounded-input lg:hidden">
            <Icon name="i-back" size={20} />
          </Link>
          <Avatar name={c.name} className="max-sm:hidden" />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base">{c.name}</h2>
            <ChannelBadge type={c.channel} name={c.page} />
          </div>
          <Switch checked={c.ai} disabled={!editable || setAi.busy} onChange={(on) => setAi.run(on)} title="When on, the AI answers this conversation on its own">
            <span className="grid leading-tight">
              <span className="max-sm:sr-only">AI replies</span>
              <span className="text-2xs font-normal text-muted max-lg:sr-only">{c.ai ? "Answering on its own" : "Paused, you reply"}</span>
            </span>
          </Switch>
          {can("calls", "edit") && (
            <Button size="sm" variant="quiet" icon="i-phone" onClick={() => dial(c.contact.phone, c.contactId, c.name)}>
              <span className="max-sm:sr-only">Call</span>
            </Button>
          )}
          <IconButton icon="i-panel" size={20} label={showDetails ? "Hide customer details" : "Show customer details"} aria-pressed={showDetails} onClick={toggleDetails} />
        </header>

        {/* Reversed, so the browser keeps the newest message in view by itself. */}
        <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto overscroll-contain" tabIndex={0} role="log" aria-label="Messages">
          <div className="flex flex-col gap-3 p-4 lg:p-6">
            {pages.hasNextPage && (
              <Button size="sm" variant="quiet" className="self-center" busy={pages.isFetchingNextPage} onClick={() => void pages.fetchNextPage()}>
                Older messages
              </Button>
            )}
            {!messages && (pages.isError ? <LoadError error={pages.error} retry={() => void pages.refetch()} /> : <Skeleton lines={6} className="max-w-sm" />)}
            {messages && <MessageList messages={messages} nameOf={(uid) => members.data?.members.find((m) => m.userId === uid)?.name} demoTranscripts={pages.data?.pages[0].transcriber === "demo"} editable={editable} />}
            {sending.map((m) => (
              <SendingMessage key={m.key} text={m.text} />
            ))}
            {typing && <AiTyping />}
          </div>
        </div>

        {editable ? (
          <div className="grid gap-2 border-t border-rule bg-paper px-3 py-2 lg:px-5 lg:py-3">
            <div className="flex items-center gap-1.5 max-lg:-mx-3 max-lg:overflow-x-auto max-lg:px-3 max-lg:scrollbar-none lg:flex-wrap">
              {can("orders", "edit") && (
                <>
                  <ChipButton icon="i-plus" onClick={() => setDialog("order")}>
                    Order
                  </ChipButton>
                  <ChipButton icon="i-link" onClick={() => setDialog("attach")}>
                    Attach order
                  </ChipButton>
                </>
              )}
              <ChipButton icon="i-plus" disabled={lead.busy} onClick={() => lead.run()}>
                Lead
              </ChipButton>
              <ChipButton icon="i-tag" onClick={() => setDialog("tags")}>
                Tags {c.tags.length > 0 && <span className="fig">{c.tags.length}</span>}
              </ChipButton>
              {!closed && (
                <ChipButton className="border-dashed" onClick={() => setDialog("simulate")}>
                  Simulate a customer
                </ChipButton>
              )}
              {c.window && (
                <span className={cn("ml-auto flex items-center gap-1 text-xs whitespace-nowrap", closed ? "text-error" : "text-muted")}>
                  <Icon name="i-clock" size={14} />
                  {closed ? "Reply window closed, send a template" : `${c.window.label} left to reply`}
                </span>
              )}
            </div>
            <Composer chat={c} closed={closed} messages={messages} send={send} />
          </div>
        ) : (
          <p className="border-t border-rule bg-paper px-5 py-3 text-sm text-muted">Your login can read messages, not answer them.</p>
        )}
      </section>

      {showDetails && (
        <aside aria-label="Customer details" className="min-h-0 overflow-y-auto border-l border-rule bg-paper max-lg:border-0">
          <Link href={url.href({ v: null })} className="flex min-h-11 items-center gap-1.5 px-5 pt-2 text-sm font-medium no-underline lg:hidden">
            <Icon name="i-back" size={16} />
            Back to the chat
          </Link>
          <ChatDetails chat={c} editable={editable} onTags={() => setDialog("tags")} onNewOrder={() => setDialog("order")} />
        </aside>
      )}

      {dialog === "order" && <NewOrderDialog conversation={c} onClose={() => setDialog(null)} />}
      {dialog === "attach" && <AttachOrderDialog chat={c} onClose={() => setDialog(null)} />}
      {dialog === "tags" && <TagDialog chat={c} onClose={() => setDialog(null)} />}
      {dialog === "simulate" && <SimulateDialog chat={c} messages={messages ?? []} onClose={() => setDialog(null)} />}
    </div>
  );
}

/** Half-written replies, kept while moving between chats. */
const drafts = new Map<string, string>();

function Composer({ chat: c, closed, messages, send }: { chat: Conversation; closed: boolean; messages?: Message[]; send: (text: string) => Promise<boolean> }) {
  const [text, setText] = useState(() => drafts.get(c.id) ?? "");
  const box = useRef<HTMLTextAreaElement>(null);
  const last = messages?.at(-1);
  const write = (value: string) => {
    setText(value);
    drafts.set(c.id, value);
  };
  const submit = async () => {
    const value = text.trim();
    if (!value) return box.current?.focus();
    write("");
    // Not sent: give the text back, unless something new was typed in the meantime.
    if (!(await send(value)) && !drafts.get(c.id)) write(value);
  };
  return (
    <>
      {!c.ai && !closed && last?.from === "customer" && (
        <Suggestions
          chatId={c.id}
          newest={last.id}
          onPick={(s) => {
            write(s);
            box.current?.focus();
          }}
        />
      )}
      <form
        className="flex items-end gap-2 rounded-card border border-rule-2 bg-cotton p-1.5 has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:-outline-offset-1 has-[textarea:focus-visible]:outline-focus"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <textarea
          ref={box}
          rows={1}
          aria-label={`Reply to ${c.name}`}
          value={text}
          disabled={closed}
          placeholder={closed ? "Free replies are closed on WhatsApp after 24 hours" : c.ai ? "Write to take over from the AI, or let it answer" : "Write a reply"}
          onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            void submit();
          }}
          className="field-sizing-content max-h-40 min-h-11 min-w-0 flex-1 resize-none bg-transparent px-2 py-2.5 text-base outline-none placeholder:text-muted lg:min-h-9.5 lg:py-2 lg:text-sm"
        />
        <Button type="submit" icon="i-send" disabled={closed}>
          <span className="max-sm:sr-only">Send</span>
        </Button>
      </form>
      <p className="text-xs text-muted max-lg:hidden">{c.ai ? "Sending a reply pauses the AI for this conversation." : "The AI stays paused until you turn it back on."}</p>
    </>
  );
}

/** What the AI would say, offered while a person is handling the chat. Asked once per new message. */
function Suggestions({ chatId, newest, onPick }: { chatId: string; newest: string; onPick: (text: string) => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ["suggestions", chatId, newest],
    queryFn: () => api.get<{ items: { text: string; lang?: string }[] }>(`/conversations/${chatId}/suggestions`),
    staleTime: Infinity,
    retry: false,
  });
  return (
    <div aria-live="polite" className="flex flex-wrap items-center gap-1.5">
      <span className="text-xs text-muted">Suggested replies</span>
      {isLoading && (
        <>
          <span aria-hidden="true" className="h-6 w-40 animate-shimmer rounded-chip bg-paper-3" />
          <span className="sr-only">Asking the AI for a reply</span>
        </>
      )}
      {data?.items.map((s) => (
        <ChipButton key={s.text} lang={s.lang} className="h-auto py-1 text-left whitespace-normal" onClick={() => onPick(s.text)}>
          {s.text}
        </ChipButton>
      ))}
      {data && !data.items.length && <span className="text-xs text-muted">The AI has no suggestion for this chat right now.</span>}
    </div>
  );
}
