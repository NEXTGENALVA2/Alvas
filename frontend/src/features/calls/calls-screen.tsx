"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Avatar, Chip, type Tone } from "@/components/ui/chip";
import { Form, Input, SelectField, TextareaField } from "@/components/ui/form";
import { Icon } from "@/components/ui/icon";
import { Loaded } from "@/components/ui/loaded";
import { Actions } from "@/components/ui/modal";
import { Alert, Empty, Facts, Overline, Page, PageHead } from "@/components/ui/page";
import { Split } from "@/components/ui/split";
import { Table, Td, Tr } from "@/components/ui/table";
import { Tabs } from "@/components/ui/tabs";
import { ORDER_DATA, StatusChip } from "@/features/orders/status";
import { useSettings, type AutoCallSettings } from "@/features/settings/use-settings";
import { api, withQuery } from "@/lib/api";
import { cn } from "@/lib/cn";
import { duration, money, plural, stamp } from "@/lib/format";
import { useUrlState } from "@/lib/hooks";
import { useAction, useApi } from "@/lib/query";
import { useSession } from "@/lib/session";
import type { Call, OrderStatus } from "@/lib/types";
import { AutoCallDialog } from "./auto-call-dialog";
import type { PhoneSetup } from "./phone";
import { useDial } from "./use-dial";

interface CallRow extends Call {
  provider: string;
  auto: boolean;
  /** The key the customer pressed on an automatic call. */
  digits: string | null;
  attempt: number;
  order: { id: string; number: number; status: OrderStatus; totalPaisa: number } | null;
}
interface CallList {
  items: CallRow[];
  counts: Record<string, number>;
  last24h: Partial<Record<Call["status"], number>>;
}

const STATUS: Record<Call["status"], string> = { RINGING: "Ringing", IN_PROGRESS: "On call", COMPLETED: "Answered", MISSED: "Missed", BUSY: "Busy", NO_ANSWER: "No answer", FAILED: "Failed" };
const MISSED: Call["status"][] = ["MISSED", "NO_ANSWER", "BUSY", "FAILED"];
const callTone = (s: Call["status"]): Tone => (MISSED.includes(s) ? "warn" : s === "IN_PROGRESS" ? "ink" : "line");
const OUTCOMES = ["Order placed", "Confirmed", "Follow up", "Call back", "Support", "Not interested", "Wrong number"];
const FILTERS = [
  ["all", "All"],
  ["missed", "Missed"],
  ["in", "Incoming"],
  ["out", "Outgoing"],
  ["auto", "Confirmation calls"],
] as const;

const numberOf = (c: Call) => (c.direction === "IN" ? c.from : c.to);
const nameOf = (c: Call) => c.contact?.name ?? numberOf(c);

export function CallsScreen() {
  const { id } = useParams<{ id?: string }>();
  const url = useUrlState();
  const { can } = useSession();
  const editable = can("calls", "edit");
  const filter = url.get("f") || "all";
  const auto = filter === "auto";
  const calls = useApi<CallList>(withQuery("/calls", { f: filter, limit: 100 }), { keep: true });
  const setup = useApi<PhoneSetup>(editable ? "/calls/setup" : null, { staleTime: 10 * 60_000 });
  const settings = useSettings();
  const [rules, setRules] = useState(false);
  const simulate = useAction(() => api.post("/calls/simulate-incoming"), { refresh: ["calls"] });
  const missed = MISSED.reduce((n, s) => n + (calls.data?.last24h[s] ?? 0), 0);
  const line = setup.data;

  return (
    <Page wide>
      <Split
        open={Boolean(id)}
        back={url.href({}, "/calls")}
        label="Call details"
        top={
          <>
            <PageHead
              title="Call center"
              actions={
                <>
                  {auto && settings.data && (
                    <Button size="sm" variant="quiet" icon="i-gear" onClick={() => setRules(true)}>
                      Confirmation call settings
                    </Button>
                  )}
                  {!auto && line?.softphone === "demo" && (
                    <Button size="sm" variant="quiet" busy={simulate.busy} onClick={() => simulate.run()}>
                      Try an incoming call
                    </Button>
                  )}
                  {line && can("store") && (
                    <ButtonLink size="sm" variant={line.connected ? "plain" : "ink"} href="/store/telephony">
                      {line.connected ? "Phone line" : "Connect a phone line"}
                    </ButtonLink>
                  )}
                </>
              }
            >
              {auto
                ? "Automatic calls ask customers to confirm: press 1 to confirm, 2 to cancel, 3 to talk to someone. The order updates by itself."
                : line?.connected
                  ? `Calls to ${line.number ?? "your line"} ring here in the browser. ${missed ? `${plural(missed, "missed call")} in the last 24 hours.` : "No missed calls in the last 24 hours."}`
                  : "Customers' calls ring in this browser, with who is calling and what they bought."}
            </PageHead>
            {auto ? settings.data && <AutoStatus rules={settings.data.autoCall} /> : editable && <Dialer disabled={line ? !line.connected : true} />}
            <Tabs label="Calls" value={filter} items={FILTERS.map(([key, label]) => ({ key, label, count: calls.data?.counts[key], href: url.href({ f: key === "all" ? null : key }, "/calls") }))} />
          </>
        }
        list={
          <Loaded query={calls}>
            {({ items }) => {
              if (auto && settings.data) return <AutoCalls items={items} rules={settings.data.autoCall} editable={editable} current={id} />;
              return items.length ? <CallTable items={items} current={id} /> : <Empty title="No calls here">{line?.connected === false ? "Connect a phone line to start taking calls in the browser." : "Calls you make and get show up here with notes and outcomes."}</Empty>;
            }}
          </Loaded>
        }
        panel={id ? <CallPanel key={id} id={id} editable={editable} /> : <Empty title="Every call, with context">When a customer rings, their name, past orders and chats show before you answer. Pick a call to add notes or call back.</Empty>}
      />
      {rules && settings.data && <AutoCallDialog rules={settings.data.autoCall} editable={can("settings", "manage")} onClose={() => setRules(false)} />}
    </Page>
  );
}

function Dialer({ disabled }: { disabled: boolean }) {
  const dial = useDial();
  return (
    <Form className="max-w-md grid-cols-[minmax(0,1fr)_auto] gap-2" onSubmit={(v) => void dial(v.number)}>
      <Input name="number" inputMode="tel" autoComplete="off" aria-label="Number to call" placeholder="Type a number to call" />
      <Button type="submit" icon="i-phone" disabled={disabled}>
        Call
      </Button>
    </Form>
  );
}

function CallTable({ items, current }: { items: CallRow[]; current?: string }) {
  const url = useUrlState();
  return (
    <Table head={["Who", "Status", { label: "Answered by", className: "max-xl:hidden" }, "When", { label: "Length", num: true }]} caption="Calls">
      {items.map((c) => {
        const href = url.href({}, `/calls/${c.id}`);
        return (
          <Tr key={c.id} href={href} selected={c.id === current}>
            <Td>
              <span className="flex items-start gap-2">
                <Icon name={c.direction === "IN" ? "i-down" : "i-up"} size={14} className={cn("mt-1", MISSED.includes(c.status) ? "text-accent-2" : "text-muted")} />
                <span className="min-w-0">
                  <span className="sr-only">{c.direction === "IN" ? "Incoming call from " : "Call to "}</span>
                  <Link href={href} scroll={false}>
                    {nameOf(c)}
                  </Link>
                  <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
                    <span className="fig">{numberOf(c)}</span>
                    {c.outcome && <Chip tone="quiet">{c.outcome}</Chip>}
                  </span>
                </span>
              </span>
            </Td>
            <Td className="max-lg:text-right">
              <Chip tone={callTone(c.status)}>{STATUS[c.status]}</Chip>
            </Td>
            <Td muted className="max-xl:hidden">
              {c.agentName ?? "–"}
            </Td>
            <Td muted className="whitespace-nowrap max-lg:pl-6">
              {stamp(c.startedAt)}
            </Td>
            <Td num>{c.durationSec ? duration(c.durationSec) : "–"}</Td>
          </Tr>
        );
      })}
    </Table>
  );
}

function CallPanel({ id, editable }: { id: string; editable: boolean }) {
  const call = useApi<Call>(`/calls/${id}`);
  const { can } = useSession();
  const dial = useDial();
  const save = useAction((v: Record<string, string>) => api.patch(`/calls/${id}`, { note: v.note || null, outcome: v.outcome || null }), { refresh: ["calls"], done: "Notes saved." });
  return (
    <Loaded query={call}>
      {(c) => (
        <div className="grid gap-5">
          <div className="flex items-center gap-3">
            <Avatar name={c.contact?.name ?? "?"} size="lg" />
            <div className="min-w-0">
              <h2 className="text-xl wrap-anywhere">{nameOf(c)}</h2>
              <p className="fig text-sm text-muted">{numberOf(c)}</p>
            </div>
          </div>
          <Facts
            items={[
              ["Call", `${c.direction === "IN" ? "Incoming" : "Outgoing"}, ${STATUS[c.status].toLowerCase()}`],
              ["When", stamp(c.startedAt)],
              ["Length", c.durationSec ? duration(c.durationSec) : "–"],
              c.contact && ["Spent with you", money(c.contact.lifetimePaisa)],
              c.contact?.address ? ["Address", c.contact.address] : null,
            ]}
          />
          {c.recordingUrl && <audio controls preload="none" src={c.recordingUrl} className="w-full" />}
          {editable && (
            <Form onSubmit={(v) => save.run(v)}>
              <SelectField label="Outcome" name="outcome" placeholder="Not set" defaultValue={c.outcome ?? ""} options={OUTCOMES.map((o) => [o, o])} />
              <TextareaField label="Notes" name="note" placeholder="What did they want?" defaultValue={c.note ?? ""} />
              <Actions>
                <Button type="submit" size="sm" busy={save.busy}>
                  Save notes
                </Button>
                <Button size="sm" variant="quiet" icon="i-phone" onClick={() => void dial(numberOf(c), c.contact?.id, c.contact?.name)}>
                  {c.status === "COMPLETED" ? "Call again" : "Call back"}
                </Button>
                {c.conversationId && can("messages") && (
                  <ButtonLink size="sm" variant="plain" href={`/messages/${c.conversationId}`}>
                    Open the chat
                  </ButtonLink>
                )}
              </Actions>
            </Form>
          )}
          {c.recentOrders && c.recentOrders.length > 0 && (
            <section className="grid gap-2">
              <Overline>Recent orders</Overline>
              <ul className="grid gap-2 text-sm">
                {c.recentOrders.map((o) => (
                  <li key={o.number} className="flex items-center gap-3">
                    <Link href={`/orders/${o.number}`} className="fig">
                      {o.number}
                    </Link>
                    <StatusChip status={o.status} />
                    <span className="ml-auto font-medium">{money(o.totalPaisa)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {c.history && c.history.length > 0 && (
            <section className="grid gap-2">
              <Overline>Earlier calls</Overline>
              <ul className="grid gap-2 text-sm">
                {c.history.map((h) => (
                  <li key={h.id} className="flex items-center gap-3">
                    <Link href={`/calls/${h.id}`} scroll={false}>
                      {stamp(h.startedAt)}
                    </Link>
                    <Chip tone={callTone(h.status)}>{STATUS[h.status]}</Chip>
                    <span className="ml-auto text-muted">{h.outcome}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </Loaded>
  );
}

/* ---------- automatic confirmation calls ---------- */

function AutoStatus({ rules: a }: { rules: AutoCallSettings }) {
  const names: Partial<Record<OrderStatus, string>> = { UNPROCESSED: "unprocessed", PENDING: "pending" };
  return a.enabled ? (
    <Alert tone="ok" icon="i-check" title={`On: new ${a.statuses.map((s) => names[s] ?? s.toLowerCase()).join(" and ")} orders get a call ${a.delayMinutes ? `${plural(a.delayMinutes, "minute")} after they come in` : "right away"}`}>
      Between {a.fromHour}:00 and {a.toHour}:00, up to {plural(a.maxAttempts, "try", "tries")}, {plural(a.retryMinutes, "minute")} apart. Orders nobody answers for go to the Follow up list.
    </Alert>
  ) : (
    <Alert tone="plain" icon="i-phone" title="Automatic calls are off">
      Turn them on in the settings, or call about one order from its page with Confirmation call.
    </Alert>
  );
}

function pressed(a: AutoCallSettings, digit: string | null, status: Call["status"]) {
  if (!digit) return status === "COMPLETED" ? "Pressed nothing" : "–";
  const meaning = digit === a.confirmKey ? "confirmed" : digit === a.cancelKey ? "cancelled" : digit === a.agentKey ? "wants to talk" : null;
  return `Pressed ${digit}${meaning ? `: ${meaning}` : ""}`;
}

function AutoCalls({ items, rules: a, editable, current }: { items: CallRow[]; rules: AutoCallSettings; editable: boolean; current?: string }) {
  const url = useUrlState();
  const press = useAction((id: string, digit: string) => api.post(`/calls/${id}/press`, { digit }), {
    refresh: ["calls", ...ORDER_DATA],
    done: (_r, _id, digit) =>
      digit === a.confirmKey ? "The customer confirmed. The order is confirmed." : digit === a.cancelKey ? "The customer cancelled. The order is cancelled." : digit === a.agentKey ? "The customer wants to talk. The order is on today's follow-up list." : "Marked as not answered.",
  });
  const waiting = items.filter((c) => c.provider === "demo" && (c.status === "RINGING" || c.status === "IN_PROGRESS"));
  const keys = [
    [a.confirmKey, "Confirm"],
    [a.cancelKey, "Cancel"],
    [a.agentKey, "Talk"],
  ].filter(([k]) => k);
  return (
    <div className="grid gap-6">
      {waiting.length > 0 && (
        <section className="grid gap-3 rounded-card bg-cotton p-4 shadow-edge">
          <div>
            <h2 className="text-base">Demo calls waiting for an answer</h2>
            <p className="text-sm text-muted">The demo line doesn&apos;t ring a real phone. Press what the customer would press.</p>
          </div>
          <ul className="grid gap-3">
            {waiting.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
                <span>
                  <strong className="font-medium">{nameOf(c)}</strong>
                  {c.order && (
                    <span className="text-muted">
                      , <Link href={`/orders/${c.order.number}`}>order {c.order.number}</Link>, {money(c.order.totalPaisa)}
                    </span>
                  )}
                </span>
                {editable && (
                  <span className="flex flex-wrap gap-1.5">
                    {keys.map(([k, label]) => (
                      <Button key={k} size="sm" variant="quiet" disabled={press.busy} onClick={() => press.run(c.id, k)}>
                        <span className="fig">{k}</span>
                        {label}
                      </Button>
                    ))}
                    <Button size="sm" variant="plain" disabled={press.busy} onClick={() => press.run(c.id, "0")}>
                      No answer
                    </Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {items.length ? (
        <Table head={["Customer", "Order", "Call", "Answer", "When"]} caption="Automatic confirmation calls">
          {items.map((c) => {
            const href = url.href({}, `/calls/${c.id}`);
            return (
              <Tr key={c.id} href={href} selected={c.id === current}>
                <Td>
                  <Link href={href} scroll={false}>
                    {nameOf(c)}
                  </Link>
                  <span className="fig block text-xs text-muted">{c.to}</span>
                </Td>
                <Td className="max-lg:text-right">
                  {c.order ? (
                    <span className="inline-flex items-center gap-2">
                      <Link href={`/orders/${c.order.number}`} className="fig">
                        {c.order.number}
                      </Link>
                      <StatusChip status={c.order.status} />
                    </span>
                  ) : (
                    "–"
                  )}
                </Td>
                <Td>
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    <Chip tone={callTone(c.status)}>{STATUS[c.status]}</Chip>
                    {c.attempt > 1 && <span className="text-xs text-muted">try {c.attempt}</span>}
                    {c.provider === "demo" && <Chip tone="quiet">Demo</Chip>}
                  </span>
                </Td>
                <Td muted={!c.digits} className="max-lg:text-right">
                  {pressed(a, c.digits, c.status)}
                </Td>
                <Td muted className="whitespace-nowrap">
                  {stamp(c.startedAt)}
                </Td>
              </Tr>
            );
          })}
        </Table>
      ) : (
        <Empty title="No automatic calls yet">Turn them on in the settings, or press Confirmation call on an order to try one.</Empty>
      )}
    </div>
  );
}
