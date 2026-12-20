"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Chip, type Tone } from "@/components/ui/chip";
import { TextareaField } from "@/components/ui/form";
import { Loaded } from "@/components/ui/loaded";
import { Actions, Modal } from "@/components/ui/modal";
import { Empty, Kpis, Page, PageHead } from "@/components/ui/page";
import { Table, Td, Tr } from "@/components/ui/table";
import { Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { api, withQuery } from "@/lib/api";
import { ago, money, num, waLink } from "@/lib/format";
import { useUrlState } from "@/lib/hooks";
import { useAction, useApi } from "@/lib/query";
import { useSession } from "@/lib/session";

type Status = "OPEN" | "REMINDED" | "RECOVERED" | "LOST";
interface Cart {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  items: { name: string; quantity: number }[];
  subtotalPaisa: number;
  status: Status;
  orderNumber: number | null;
  lastActivityAt: string;
  remindedAt: string | null;
}
interface Carts {
  items: Cart[];
  counts: Partial<Record<Status, number>>;
  value: Partial<Record<Status, number>>;
}
interface Reminder {
  message: string;
  phone: string | null;
}
const STATUS: readonly (readonly [Status, string, Tone])[] = [
  ["OPEN", "Left", "warn"],
  ["REMINDED", "Reminded", "line"],
  ["RECOVERED", "Ordered", "ok"],
  ["LOST", "Lost", "quiet"],
];

/** Website visitors who left their phone number but did not order. */
export function CartsScreen() {
  const url = useUrlState();
  const { can } = useSession();
  const editable = can("carts", "edit");
  const status = url.get("s");
  const carts = useApi<Carts>(withQuery("/carts", { status }), { keep: true });
  const [reminder, setReminder] = useState<Reminder | null>(null);
  const remind = useAction((id: string) => api.post<Reminder>(`/carts/${id}/remind`), { refresh: ["carts"] });
  const lost = useAction((id: string) => api.patch(`/carts/${id}`, { status: "LOST" }), { refresh: ["carts"], done: "Marked as lost." });
  return (
    <Page>
      <PageHead title="Abandoned carts">People who filled their cart and phone number on your website but didn&apos;t place the order. Send them a reminder with a link that refills their cart.</PageHead>
      <Loaded query={carts}>
        {({ items, counts: c, value }) => {
          const back = c.RECOVERED ?? 0;
          const contacted = back + (c.REMINDED ?? 0) + (c.LOST ?? 0);
          return (
            <>
              <Kpis
                items={[
                  { label: "Left in carts", value: num(c.OPEN), note: money(value.OPEN) },
                  { label: "Reminded", value: num(c.REMINDED) },
                  { label: "Came back and ordered", value: num(back), note: `${money(value.RECOVERED)}${contacted ? `, ${Math.round((back / contacted) * 100)}% of those contacted` : ""}` },
                  { label: "Lost", value: num(c.LOST) },
                ]}
              />
              <Tabs label="Status" value={status} items={[{ key: "", label: "All", href: url.href({ s: null }) }, ...STATUS.map(([key, label]) => ({ key: key as string, label, count: c[key] ?? 0, href: url.href({ s: key }) }))]} />
              {items.length ? (
                <Table head={["Customer", "Cart", { label: "Value", num: true }, "Status", "Last seen", ...(editable ? [{ label: "Actions", hidden: true }] : [])]} caption="Abandoned carts">
                  {items.map((k) => {
                    const st = STATUS.find(([key]) => key === k.status);
                    return (
                      <Tr key={k.id}>
                        <Td>
                          {k.name || "No name"}
                          <span className="fig block text-xs text-muted">{k.phone ?? k.email}</span>
                        </Td>
                        <Td className="max-lg:order-3 max-lg:col-span-2">{k.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}</Td>
                        <Td num>{money(k.subtotalPaisa)}</Td>
                        <Td className="max-lg:order-4">
                          <Chip tone={st?.[2]}>{st?.[1]}</Chip>{" "}
                          {k.orderNumber && (
                            <Link href={`/orders/${k.orderNumber}`} className="fig">
                              {k.orderNumber}
                            </Link>
                          )}
                        </Td>
                        <Td muted className="text-xs max-lg:order-5">
                          {ago(k.lastActivityAt)}
                          {k.remindedAt && <span className="block">reminded {ago(k.remindedAt)}</span>}
                        </Td>
                        {editable && (
                          <Td className="max-lg:order-6 max-lg:col-span-2">
                            <div className="flex gap-2 lg:justify-end">
                              {k.status !== "RECOVERED" && k.phone && (
                                <Button
                                  size="sm"
                                  variant="quiet"
                                  busy={remind.busyOn(k.id)}
                                  onClick={async () => {
                                    const r = await remind.run(k.id);
                                    if (r) setReminder(r);
                                  }}
                                >
                                  {k.status === "REMINDED" ? "Remind again" : "Send reminder"}
                                </Button>
                              )}
                              {(k.status === "OPEN" || k.status === "REMINDED") && (
                                <Button size="sm" variant="plain" busy={lost.busyOn(k.id)} onClick={() => lost.run(k.id)}>
                                  Lost
                                </Button>
                              )}
                            </div>
                          </Td>
                        )}
                      </Tr>
                    );
                  })}
                </Table>
              ) : (
                <Empty title="No abandoned carts">When someone types their phone at checkout and leaves, the cart shows here after 30 minutes.</Empty>
              )}
            </>
          );
        }}
      </Loaded>
      {reminder && <ReminderDialog reminder={reminder} onClose={() => setReminder(null)} />}
    </Page>
  );
}

function ReminderDialog({ reminder, onClose }: { reminder: Reminder; onClose: () => void }) {
  const [text, setText] = useState(reminder.message);
  return (
    <Modal title="Send the reminder" size="sm" onClose={onClose}>
      <TextareaField label="Message" rows={6} value={text} onChange={(e) => setText(e.target.value)} help="It opens in WhatsApp with this text, ready for you to send." />
      <Actions>
        {reminder.phone && (
          <ButtonLink href={waLink(reminder.phone, text)} target="_blank" rel="noopener">
            Open WhatsApp
          </ButtonLink>
        )}
        <Button variant="quiet" icon="i-copy" onClick={() => void navigator.clipboard.writeText(text).then(() => toast("Copied."))}>
          Copy
        </Button>
      </Actions>
    </Modal>
  );
}
