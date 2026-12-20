"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Check, FieldRow, Form, Input, Select, SelectField, TextField } from "@/components/ui/form";
import { Loaded } from "@/components/ui/loaded";
import { Actions } from "@/components/ui/modal";
import { Card, Empty, Note, Page, PageHead } from "@/components/ui/page";
import { Table, Td, Tr } from "@/components/ui/table";
import { Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { UrlSearch } from "@/components/ui/url-search";
import { statusLabel } from "@/features/orders/status";
import { useSettings, type CheckoutSettings, type PrintSettings, type ShopSettings } from "@/features/settings/use-settings";
import { api, withQuery } from "@/lib/api";
import { currencySymbol, day, toPaisa, toTaka } from "@/lib/format";
import { useUrlState } from "@/lib/hooks";
import { useAction, useApi } from "@/lib/query";
import { useSession } from "@/lib/session";
import type { Order } from "@/lib/types";

const TABS = [
  ["rules", "Checkout rules"],
  ["lists", "Block and allow lists"],
  ["print", "Printing"],
  ["voice", "Voice messages"],
] as const;

/** How the website takes orders, who may not order, paper sizes and voice transcripts. */
export function CheckoutScreen({ tab: asked }: { tab?: string }) {
  const tab = TABS.find(([k]) => k === asked)?.[0] ?? "rules";
  const settings = useSettings();
  return (
    <Page>
      <PageHead title="Checkout and blocking">How your website takes orders, who can&apos;t order, invoice and label sizes, and voice message transcripts.</PageHead>
      <Tabs label="Settings" value={tab} items={TABS.map(([key, label]) => ({ key, label, href: key === "rules" ? "/checkout" : `/checkout/${key}` }))} />
      {tab === "lists" ? (
        <Lists />
      ) : (
        <Loaded query={settings}>
          {(s) => (
            <>
              {tab === "rules" && <Rules initial={s.checkout} />}
              {tab === "print" && <Printing initial={s.print} sizes={s.meta.printSizes} />}
              {tab === "voice" && <Voice initial={s.transcribe} />}
            </>
          )}
        </Loaded>
      )}
    </Page>
  );
}

/** One settings section: its fields, and a save button that only shows for people who may change it. */
function Section<K extends keyof Omit<ShopSettings, "meta">>({ section, value, extra, children }: { section: K; value: ShopSettings[K]; extra?: ReactNode; children: ReactNode }) {
  const { can } = useSession();
  const editable = can("settings", "manage");
  const save = useAction(() => api.patch(`/settings/${section}`, value), { refresh: ["settings"], done: "Saved." });
  return (
    <Form className="max-w-3xl gap-4" onSubmit={() => save.run()}>
      <fieldset disabled={!editable} className="grid gap-4">
        {children}
      </fieldset>
      <Actions>
        {editable ? (
          <Button type="submit" busy={save.busy}>
            Save
          </Button>
        ) : (
          <Note>You can look at these settings. Only an admin can change them.</Note>
        )}
        {extra}
      </Actions>
    </Form>
  );
}

function Rules({ initial }: { initial: CheckoutSettings }) {
  const [v, setV] = useState(initial);
  const set = (change: Partial<CheckoutSettings>) => setV({ ...v, ...change });
  const [min, setMin] = useState(toTaka(initial.minOrderPaisa));
  const box = (key: keyof CheckoutSettings) => ({ checked: Boolean(v[key]), onChange: (e: React.ChangeEvent<HTMLInputElement>) => set({ [key]: e.target.checked }) });
  const count = (key: "blockAfterCancels" | "blockAfterReturns" | "duplicateHours", max: number) => ({ type: "number", min: 0, max, required: true, value: v[key], onChange: (e: React.ChangeEvent<HTMLInputElement>) => set({ [key]: e.target.value === "" ? 0 : Number(e.target.value) }) });
  return (
    <Section section="checkout" value={{ ...v, minOrderPaisa: toPaisa(min || 0) }}>
      <Card>
        <h2 className="text-lg">Taking orders</h2>
        <Check {...box("paused")} help="Visitors can browse but not order. Use it during holidays or when stock runs out.">
          Pause website checkout
        </Check>
        <TextField label="Message while paused" maxLength={300} value={v.pausedMessage} onChange={(e) => set({ pausedMessage: e.target.value })} />
        <FieldRow>
          <Check {...box("cod")} help="They pay when the parcel arrives">
            Cash on delivery
          </Check>
          <Check {...box("online")} help="Needs a payment gateway in Couriers and payments">
            Online payment (bKash, card…)
          </Check>
        </FieldRow>
        <FieldRow>
          <TextField label={`Smallest order ${currencySymbol()}`} type="number" min={0} step="0.01" value={min} onChange={(e) => setMin(e.target.value)} help="0 for no minimum" />
          <SelectField label="New website orders start as" value={v.newOrderStatus} onChange={(e) => set({ newOrderStatus: e.target.value as CheckoutSettings["newOrderStatus"] })} options={(["UNPROCESSED", "PENDING", "CONFIRMED"] as const).map((s) => [s, statusLabel(s)])} />
        </FieldRow>
        <Check {...box("askEmail")}>Ask for an email at checkout</Check>
      </Card>
      <Card>
        <h2 className="text-lg">Fake and repeat orders</h2>
        <FieldRow>
          <TextField label="Block after this many cancelled orders" help="0 to turn off" {...count("blockAfterCancels", 50)} />
          <TextField label="…or this many returned parcels" help="0 to turn off" {...count("blockAfterReturns", 50)} />
        </FieldRow>
        <TextField label="Flag a repeat order from the same phone within (hours)" help="It shows in Orders under Duplicates so you don't ship twice. 0 to turn off." {...count("duplicateHours", 720)} />
        <Check {...box("allowListOnly")} help="For wholesale or members-only shops">
          Only numbers on the allow list may order
        </Check>
        <TextField label="What a blocked customer sees" maxLength={300} value={v.blockedMessage} onChange={(e) => set({ blockedMessage: e.target.value })} />
      </Card>
    </Section>
  );
}

function Printing({ initial, sizes }: { initial: PrintSettings; sizes: { key: string; label: string }[] }) {
  const [v, setV] = useState(initial);
  const set = (change: Partial<PrintSettings>) => setV({ ...v, ...change });
  const box = (key: "showLogo" | "showBarcode" | "showPrices") => ({ checked: v[key], onChange: (e: React.ChangeEvent<HTMLInputElement>) => set({ [key]: e.target.checked }) });
  const preview = useAction(async () => {
    const { items } = await api.get<{ items: Order[] }>("/orders?limit=1");
    if (!items[0]) return toast("Make an order first.");
    await api.openHtml(withQuery("/orders/print", { ids: items[0].id, size: v.defaultSize, auto: 0 }));
  });
  return (
    <Section
      section="print"
      value={v}
      extra={
        <Button variant="quiet" icon="i-print" busy={preview.busy} onClick={() => preview.run()}>
          Preview with the latest order
        </Button>
      }
    >
      <Card>
        <h2 className="text-lg">Invoices and labels</h2>
        <SelectField label="Paper size" value={v.defaultSize} onChange={(e) => set({ defaultSize: e.target.value })} options={sizes.map((s) => [s.key, s.label])} help="You can pick another size each time you print" />
        <Check {...box("showLogo")}>Show the logo</Check>
        <TextField label="Logo link" type="url" maxLength={500} placeholder="https://…" value={v.logoUrl} onChange={(e) => set({ logoUrl: e.target.value })} />
        <Check {...box("showBarcode")} help="Scan it when packing or at pickup">
          Print a barcode with the order number
        </Check>
        <Check {...box("showPrices")} help="Untick for gift orders and labels">
          Show prices
        </Check>
        <TextField label="Footer" maxLength={300} value={v.footer} onChange={(e) => set({ footer: e.target.value })} />
      </Card>
    </Section>
  );
}

function Voice({ initial }: { initial: ShopSettings["transcribe"] }) {
  const [v, setV] = useState(initial);
  // The chat API says which speech-to-text service the server uses.
  const chats = useApi<{ items: { id: string }[] }>("/conversations?limit=1");
  const first = chats.data?.items[0]?.id;
  const service = useApi<{ transcriber: string }>(first ? `/conversations/${first}/messages?limit=1` : null).data?.transcriber;
  return (
    <Section section="transcribe" value={v}>
      <Card>
        <h2 className="text-lg">Voice messages</h2>
        {service === "demo" && (
          <Note icon="i-alert">
            No speech-to-text key is set, so transcripts are samples. Add <code>OPENAI_API_KEY</code> or <code>DEEPGRAM_API_KEY</code> to the backend&apos;s .env for real ones.
          </Note>
        )}
        {service && service !== "demo" && <Note>Transcripts come from {service === "openai" ? "OpenAI" : "Deepgram"}.</Note>}
        <Check checked={v.auto} onChange={(e) => setV({ ...v, auto: e.target.checked })} help="Otherwise press Transcribe under a voice message. The AI reply reads the transcript too.">
          Transcribe every voice message as it arrives
        </Check>
        <SelectField
          label="Customers mostly speak"
          value={v.language}
          onChange={(e) => setV({ ...v, language: e.target.value })}
          options={[
            ["bn", "Bangla"],
            ["en", "English"],
            ["hi", "Hindi"],
            ["auto", "Detect it"],
          ]}
        />
      </Card>
    </Section>
  );
}

interface ListEntry {
  id: string;
  list: "block" | "allow";
  kind: string;
  value: string;
  name: string | null;
  reason: string | null;
  createdAt: string;
}
interface Risk {
  orders: number;
  delivered?: number;
  returned?: number;
  cancelled?: number;
  successRate?: number | null;
  blocked?: boolean;
  allowed?: boolean;
}

/** Phone numbers, emails and addresses that may not order, or always may. */
function Lists() {
  const url = useUrlState();
  const { can, flag } = useSession();
  const editable = can("customers", "edit");
  const lists = useApi<ListEntry[]>(withQuery("/lists", { q: url.get("q") }), { keep: true });
  const add = useAction((v: Record<string, string>) => api.post("/lists", { list: v.list, kind: v.kind, value: v.value, reason: v.reason || undefined }), { refresh: ["lists", "orders"], done: "Added." });
  const remove = useAction((id: string) => api.del(`/lists/${id}`), { refresh: ["lists", "orders"], done: "Removed from the list." });
  const [risk, setRisk] = useState<Risk | null>(null);
  const check = useAction((phone: string) => api.get<Risk>(withQuery("/lists/check", { phone })));
  return (
    <div className="grid gap-5">
      {editable && (
        <Card as="div" className="max-w-3xl">
          <h2 className="text-base">Block or allow someone</h2>
          <Form className="grid-cols-2 sm:grid-cols-[auto_auto_minmax(0,1fr)_minmax(0,1fr)_auto]" onSubmit={async (v, form) => (await add.run(v)) !== undefined && form.reset()}>
            <Select
              name="list"
              aria-label="List"
              options={[
                ["block", "Block"],
                ["allow", "Allow"],
              ]}
            />
            <Select
              name="kind"
              aria-label="Kind"
              options={[
                ["phone", "Phone"],
                ["email", "Email"],
                ["ip", "IP address"],
              ]}
            />
            <Input name="value" required minLength={3} aria-label="Number or address" placeholder="01712345678" className="max-sm:col-span-2" />
            <Input name="reason" aria-label="Reason" placeholder="Why (optional)" maxLength={200} className="max-sm:col-span-2" />
            <Button type="submit" busy={add.busy} className="max-sm:col-span-2">
              Add
            </Button>
          </Form>
        </Card>
      )}
      <Card as="div" className="max-w-3xl">
        <h2 className="text-base">Check a number&apos;s history</h2>
        <Form
          className="flex gap-3"
          onSubmit={async (v) => {
            const r = v.phone ? await check.run(v.phone) : undefined;
            if (r) setRisk(r);
          }}
        >
          <Input name="phone" inputMode="tel" aria-label="Phone number" placeholder="Phone number" className="min-w-0 flex-1 sm:max-w-64" />
          <Button type="submit" variant="quiet" busy={check.busy}>
            Check
          </Button>
        </Form>
        <p aria-live="polite" className="flex min-h-5.5 flex-wrap items-center gap-2 text-sm empty:hidden">
          {risk?.blocked && <Chip tone="bad">Blocked</Chip>}
          {risk?.allowed && <Chip tone="ok">Allowed</Chip>}
          {risk && (risk.orders ? `${risk.orders} orders: ${risk.delivered} delivered, ${risk.returned} returned, ${risk.cancelled} cancelled${risk.successRate != null ? ` (${risk.successRate}% received)` : ""}` : "No orders from this number yet.")}
        </p>
      </Card>
      <UrlSearch label="Search the lists" placeholder="Number, address or reason" className="max-w-sm" />
      <Loaded query={lists}>
        {(rows) =>
          rows.length ? (
            <Table head={["List", "Number or address", "Why", { label: "Added", className: "max-lg:hidden" }, ...(editable && flag("delete") ? [{ label: "Remove", hidden: true }] : [])]} caption="Blocked and allowed">
              {rows.map((x) => (
                <Tr key={x.id}>
                  <Td className="max-lg:order-2">
                    <Chip tone={x.list === "block" ? "bad" : "ok"}>{x.list === "block" ? "Blocked" : "Allowed"}</Chip>
                  </Td>
                  <Td className="max-lg:order-1">
                    <span className="fig wrap-anywhere">{x.value}</span>
                    {x.name && <span className="block text-xs text-muted">{x.name}</span>}
                  </Td>
                  <Td className="max-lg:order-3">{x.reason}</Td>
                  <Td muted wideOnly>
                    {day(x.createdAt)}
                  </Td>
                  {editable && flag("delete") && (
                    <Td className="text-right max-lg:order-4">
                      <Button size="sm" variant="plain" busy={remove.busyOn(x.id)} onClick={() => remove.run(x.id)}>
                        Remove
                      </Button>
                    </Td>
                  )}
                </Tr>
              ))}
            </Table>
          ) : (
            <Empty title={url.get("q") ? "Nothing matches" : "Nobody blocked or allowed"}>Block numbers that send fake orders or never take their parcel. They see your message instead of the order form. Numbers are also blocked automatically after the cancels and returns you set.</Empty>
          )
        }
      </Loaded>
    </div>
  );
}
