"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Button, IconButton } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form";
import { Icon } from "@/components/ui/icon";
import { toast } from "@/components/ui/toast";
import { paymentModeLabel, statusLabel, viaLabel } from "@/features/orders/status";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { dayName, money, time, titleCase } from "@/lib/format";
import { useAction, useApi } from "@/lib/query";
import type { Message, Order } from "@/lib/types";
import { isVoice, VoiceMessage } from "./voice";

interface Props {
  messages: Message[];
  nameOf: (userId: string) => string | undefined;
  demoTranscripts: boolean;
  editable: boolean;
}

/** The chat itself, oldest first, with a line where a new day starts. */
export function MessageList({ messages, ...rest }: Props) {
  return messages.map((m, i) => {
    const day = dayName(m.createdAt);
    const newDay = i === 0 || dayName(messages[i - 1].createdAt) !== day;
    return (
      <div key={m.id} className="contents">
        {newDay && <p className="self-center py-1 text-xs text-muted">{day}</p>}
        <MessageItem message={m} {...rest} />
      </div>
    );
  });
}

const ATTACHED: Record<string, string> = { cancel: "wants to cancel", change: "wants to change or exchange", delivery: "asking about delivery", payment: "about payment", complaint: "complaint", other: "attached" };

function MessageItem({ message: m, nameOf, demoTranscripts, editable }: { message: Message } & Omit<Props, "messages">) {
  if (m.draft) return <DraftReply message={m} editable={editable} />;
  if (m.type === "ORDER_CARD" && m.order) return <OrderSlip number={m.order.number} reason={m.meta?.linkReason} />;
  if (m.from === "system") {
    return (
      <p className="flex max-w-[52ch] items-center gap-1.5 self-center rounded-panel border border-rule-2 bg-paper/70 px-3 py-1 text-center text-xs text-muted">
        <Icon name="i-alert" size={14} className="text-accent-2" />
        {m.text}
      </p>
    );
  }
  const incoming = m.from === "customer";
  const ad = m.meta?.referral?.adTitle;
  return (
    <div className={cn("grid max-w-[min(62ch,88%)] gap-1 lg:max-w-[min(62ch,78%)]", incoming ? "self-start" : "justify-items-end self-end")}>
      {ad && (
        <span className="flex items-center gap-1 text-xs text-muted">
          <Icon name="i-post" size={12} />
          Ad: {ad}
        </span>
      )}
      <Bubble incoming={incoming} human={m.from === "human"} lang={m.lang}>
        {isVoice(m) ? <VoiceMessage message={m} demo={demoTranscripts} editable={editable} /> : <Content message={m} />}
      </Bubble>
      {incoming ? <span className="text-xs text-muted">{time(m.createdAt)}</span> : <SentLine message={m} nameOf={nameOf} editable={editable} />}
    </div>
  );
}

function Bubble({ incoming, human, lang, children }: { incoming: boolean; human?: boolean; lang?: string | null; children: ReactNode }) {
  return (
    <div lang={lang ?? undefined} className={cn("rounded-bubble px-4 py-2.5 text-sm wrap-anywhere whitespace-pre-wrap", incoming ? "rounded-bl-[4px] surface-cotton shadow-stock" : "rounded-br-[4px] text-board-type shadow-cast", !incoming && (human ? "bg-ink-2" : "bg-board"))}>
      {children}
    </div>
  );
}

function Content({ message: m }: { message: Message }) {
  const pictures = m.media?.filter((x) => x.url && (x.type === "image" || x.mime?.startsWith("image/"))) ?? [];
  return (
    <>
      {pictures.map((p) => (
        <a key={p.url} href={p.url} target="_blank" rel="noopener" className="mb-1 block">
          <img src={p.url} alt="Picture from the chat" loading="lazy" className="max-h-72 rounded-card" />
        </a>
      ))}
      {m.text || (pictures.length ? null : <span className="opacity-75">{titleCase(m.type)} message</span>)}
    </>
  );
}

/** Under our own messages: who sent it, whether it arrived, and was the AI right. */
function SentLine({ message: m, nameOf, editable }: { message: Message } & Pick<Props, "nameOf" | "editable">) {
  const retry = useAction(() => api.post(`/messages/${m.id}/retry`), { refresh: ["conversations"], done: "Sending it again." });
  const [rated, setRated] = useState<1 | -1 | null>(null);
  const rate = useAction((value: 1 | -1) => api.post(`/messages/${m.id}/feedback`, { value }));
  if (m.status === "FAILED") {
    return (
      <span className="flex flex-wrap items-center justify-end gap-2 text-xs text-error">
        <Icon name="i-alert" size={14} />
        Not sent{m.error ? `: ${m.error}` : ""}
        {editable && (
          <Button size="sm" variant="quiet" busy={retry.busy} onClick={() => retry.run()}>
            Try again
          </Button>
        )}
      </span>
    );
  }
  const by = m.authorId ? (nameOf(m.authorId) ?? "a teammate") : "you";
  return (
    <span className="group flex items-center gap-1.5 text-xs text-muted">
      {m.from === "ai" && editable && (
        <span className={cn("flex opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100", rated && "opacity-100")}>
          {([1, -1] as const).map((v) => (
            <IconButton
              key={v}
              icon={v === 1 ? "i-up" : "i-down"}
              size={12}
              label={v === 1 ? "Good answer" : "Bad answer"}
              aria-pressed={rated === v}
              className={cn("size-6 lg:size-6", rated === v && "bg-paper-3 text-accent-2")}
              onClick={async () => {
                if (await rate.run(v)) {
                  setRated(v);
                  toast("Thanks. This teaches the AI what works.");
                }
              }}
            />
          ))}
        </span>
      )}
      <span>
        {m.from === "ai" ? (
          <>
            Replied automatically{m.latencyMs ? <> in <span className="fig">{(m.latencyMs / 1000).toFixed(1)}</span> s</> : null} at {time(m.createdAt)}
          </>
        ) : (
          `Sent by ${by} at ${time(m.createdAt)}`
        )}
      </span>
      <Icon name={m.status === "PENDING" ? "i-clock" : "i-checks"} size={14} className={m.status === "READ" ? "text-sea" : undefined} />
    </span>
  );
}

/** A message on its way, shown before the server has it. */
export function SendingMessage({ text }: { text: string }) {
  return (
    <div className="grid max-w-[min(62ch,88%)] justify-items-end gap-1 self-end opacity-70">
      <Bubble incoming={false} human>
        {text}
      </Bubble>
      <span className="text-xs text-muted">Sending…</span>
    </div>
  );
}

export function AiTyping() {
  return (
    <p role="status" className="flex items-center gap-1 self-end text-xs text-muted">
      {[0, 150, 300].map((delay) => (
        <i key={delay} className="size-1.5 animate-blink rounded-full bg-muted" style={{ animationDelay: `${delay}ms` }} />
      ))}
      <span className="ml-1">AI is writing</span>
    </p>
  );
}

/** Approval mode: the AI wrote a reply and waits for a person to send it. */
function DraftReply({ message: m, editable }: { message: Message; editable: boolean }) {
  const [text, setText] = useState(m.text ?? "");
  const send = useAction(() => api.post(`/messages/${m.id}/approve`, { text: text.trim() }), { refresh: ["conversations"], done: "Reply sent." });
  const drop = useAction(() => api.del(`/messages/${m.id}/draft`), { refresh: ["conversations"], done: "Draft thrown away." });
  return (
    <div className="grid w-full max-w-[min(62ch,92%)] gap-2 self-end rounded-panel border border-dashed border-accent-2/60 bg-cotton p-3">
      <p className="flex items-center gap-1.5 text-xs font-medium text-accent-2">
        <Icon name="i-spark" size={14} />
        The AI wrote this reply. Check it before it goes out.
      </p>
      <Textarea aria-label="Drafted reply" lang={m.lang ?? undefined} value={text} disabled={!editable} onChange={(e) => setText(e.target.value)} />
      {editable && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" icon="i-send" busy={send.busy} disabled={!text.trim() || drop.busy} onClick={() => send.run()}>
            Send
          </Button>
          <Button size="sm" variant="plain" busy={drop.busy} disabled={send.busy} onClick={() => drop.run()}>
            Throw away
          </Button>
        </div>
      )}
    </div>
  );
}

/** An order inside the chat, like a slip of paper on the desk. */
function OrderSlip({ number, reason }: { number: number; reason?: string }) {
  const { data: o } = useApi<Order>(`/orders/${number}`, { staleTime: 60_000 });
  const attached = reason && reason !== "placed";
  const line = "flex justify-between gap-4 py-1.5";
  return (
    <article aria-label={`Order ${number}`} className={cn("my-2 w-full max-w-[400px] self-center rounded-card surface-cotton p-5 text-sm shadow-lift", attached && "border-l-3 border-accent-2")}>
      <div className="mb-2 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base">
            Order{" "}
            <Link href={`/orders/${number}`} className="fig">
              {number}
            </Link>{" "}
            {attached ? `attached: ${ATTACHED[reason] ?? "attached"}` : "placed"}
          </h3>
          {o && <p className="text-xs text-muted">{attached ? `${statusLabel(o.status)}, came from ${viaLabel(o.via).toLowerCase()}` : `${paymentModeLabel(o.paymentMode)}, created by ${o.createdBy === "AI" ? "the AI" : "the team"}`}</p>}
        </div>
        {o?.trackingCode && <span className="stamp">Booked</span>}
      </div>
      {o && (
        <>
          {o.items.map((i) => (
            <div key={i.id} className={line}>
              <span>
                {i.name}
                {i.quantity > 1 && <span className="text-muted"> x{i.quantity}</span>}
              </span>
              <span className="fig">{money(i.quantity * i.unitPricePaisa)}</span>
            </div>
          ))}
          <div className={line}>
            <span>Delivery</span>
            <span className="fig">{money(o.deliveryChargePaisa)}</span>
          </div>
          <div className={cn(line, "border-t border-rule-2 font-semibold")}>
            <span>{o.duePaisa > 0 ? "Total to collect" : "Total, paid"}</span>
            <span className="fig">{money(o.duePaisa || o.totalPaisa)}</span>
          </div>
          <p className="mt-1 flex items-start gap-2 border-t border-dashed border-rule-2 pt-2 text-xs text-muted">
            <Icon name="i-truck" size={16} />
            {o.trackingCode ? (
              <span>
                {o.courierName ?? o.courier} pickup booked, tracking <span className="fig">{o.trackingCode}</span>
              </span>
            ) : (
              "Courier not booked yet"
            )}
          </p>
        </>
      )}
    </article>
  );
}
