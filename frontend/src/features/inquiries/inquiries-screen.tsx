"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Chip, type Tone } from "@/components/ui/chip";
import { confirmAction } from "@/components/ui/confirm";
import { FieldRow, Form, Segmented, SelectField, TextareaField, TextField } from "@/components/ui/form";
import { Icon } from "@/components/ui/icon";
import { Loaded } from "@/components/ui/loaded";
import { Actions, Modal } from "@/components/ui/modal";
import { Empty, Facts, Note, Page, PageHead } from "@/components/ui/page";
import { Split } from "@/components/ui/split";
import { Table, Td, Tr } from "@/components/ui/table";
import { Tabs } from "@/components/ui/tabs";
import { UrlSearch } from "@/components/ui/url-search";
import { useDial } from "@/features/calls/use-dial";
import { api, withQuery } from "@/lib/api";
import { ago, currencySymbol, day, money, num, stamp, toTaka, waLink } from "@/lib/format";
import { useUrlState } from "@/lib/hooks";
import { useAction, useApi } from "@/lib/query";
import { useSession } from "@/lib/session";
import type { Members } from "@/lib/types";

type Status = "NEW" | "IN_PROGRESS" | "QUOTED" | "WON" | "LOST";
interface Inquiry {
  id: string;
  number: number;
  type: "customer" | "corporate";
  status: Status;
  name: string;
  company: string | null;
  phone: string | null;
  email: string | null;
  products: string | null;
  quantity: number | null;
  budgetPaisa: number | null;
  quoteAmountPaisa: number | null;
  neededBy: string | null;
  message: string;
  source: string;
  details: Record<string, unknown> | null;
  notes: string | null;
  assigneeId: string | null;
  assignee: string | null;
  contactId: string | null;
  createdAt: string;
}
interface InquiryList {
  items: Inquiry[];
  counts: Partial<Record<Status, number>>;
}
const STATUS: readonly (readonly [Status, string, Tone])[] = [
  ["NEW", "New", "warn"],
  ["IN_PROGRESS", "Working on it", "line"],
  ["QUOTED", "Quote sent", "line"],
  ["WON", "Won", "ok"],
  ["LOST", "Lost", "quiet"],
];
const SOURCE: Record<string, string> = { website: "Website form", chat: "Chat", phone: "Phone call", manual: "Added by hand", email: "Email" };

function InquiryStatus({ status }: { status: Status }) {
  const s = STATUS.find(([k]) => k === status);
  return <Chip tone={s?.[2]}>{s?.[1] ?? status}</Chip>;
}

/** Questions and bulk requests, with the chosen one beside the list (/inquiries/<id>). */
export function InquiriesScreen() {
  const { id } = useParams<{ id?: string }>();
  const url = useUrlState();
  const { can } = useSession();
  const editable = can("inquiries", "edit");
  const status = url.get("s");
  const type = url.get("t");
  const list = useApi<InquiryList>(withQuery("/inquiries", { status, type, q: url.get("q") }), { keep: true });
  const [dialog, setDialog] = useState<"new" | "form" | null>(null);
  const back = url.href({}, "/inquiries");
  const counts = list.data?.counts;
  const total = Object.values(counts ?? {}).reduce((a, b) => a + b, 0);
  return (
    <Page wide>
      <Split
        wide
        open={Boolean(id)}
        back={back}
        label="Inquiry"
        top={
          <>
            <PageHead
              title="Inquiries"
              actions={
                editable && (
                  <>
                    <Button size="sm" icon="i-plus" onClick={() => setDialog("new")}>
                      Add inquiry
                    </Button>
                    <Button size="sm" variant="quiet" icon="i-link" onClick={() => setDialog("form")}>
                      Form on your website
                    </Button>
                  </>
                )
              }
            >
              Questions and bulk or custom requests from customers and companies, from your website form, chats and calls. Reply, send a quote and track it to a sale.
            </PageHead>
            <Tabs label="Status" value={status} items={[{ key: "", label: "All", count: counts && total, href: url.href({ s: null }, "/inquiries") }, ...STATUS.map(([key, label]) => ({ key: key as string, label, count: counts && (counts[key] ?? 0), href: url.href({ s: key }, "/inquiries") }))]} />
            <div className="flex flex-wrap items-center gap-3">
              <Segmented
                label="From"
                small
                value={type}
                onChange={(t) => url.set({ t })}
                options={[
                  ["", "Everyone"],
                  ["customer", "Customers"],
                  ["corporate", "Companies"],
                ]}
              />
              <UrlSearch label="Search inquiries" placeholder="Name, company, phone or product" className="flex-[1_1_16rem]" />
            </div>
          </>
        }
        list={
          <Loaded query={list}>
            {({ items }) =>
              items.length ? (
                <Table head={["#", "From", "Wants", "Status", { label: "Received", className: "max-lg:hidden" }]} caption="Inquiries">
                  {items.map((i) => {
                    const href = url.href({}, `/inquiries/${i.id}`);
                    return (
                      <Tr key={i.id} href={href} selected={i.id === id}>
                        <Td className="fig" wideOnly>
                          {i.number}
                        </Td>
                        <Td>
                          <Link href={href} scroll={false}>
                            {i.name}
                          </Link>
                          {i.type === "corporate" && (
                            <span className="block text-xs text-muted">
                              <Icon name="i-store" size={12} className="mr-1 inline" />
                              {i.company || "Company"}
                            </span>
                          )}
                        </Td>
                        <Td className="max-lg:order-3 max-lg:col-span-2">
                          <span className="line-clamp-1">{i.products || i.message}</span>
                          {i.quantity && (
                            <span className="block text-xs text-muted">
                              {num(i.quantity)} pcs{i.budgetPaisa ? `, budget ${money(i.budgetPaisa)}` : ""}
                            </span>
                          )}
                        </Td>
                        <Td>
                          <InquiryStatus status={i.status} />
                        </Td>
                        <Td muted wideOnly className="whitespace-nowrap">
                          {ago(i.createdAt)}
                        </Td>
                      </Tr>
                    );
                  })}
                </Table>
              ) : (
                <Empty title="No inquiries here">Add an Inquiry form block to your website, or note one from a call or chat with Add inquiry.</Empty>
              )
            }
          </Loaded>
        }
        panel={<Loaded query={list}>{({ items }) => <InquiryPanel inquiry={items.find((i) => i.id === id)} editable={editable} back={back} />}</Loaded>}
      />
      {dialog === "new" && <NewInquiryDialog onClose={() => setDialog(null)} />}
      {dialog === "form" && <WebsiteFormDialog onClose={() => setDialog(null)} />}
    </Page>
  );
}

function InquiryPanel({ inquiry: i, editable, back }: { inquiry?: Inquiry; editable: boolean; back: string }) {
  const { can, flag } = useSession();
  const router = useRouter();
  const dial = useDial();
  const members = useApi<Members>("/workspace/members", { staleTime: 5 * 60_000 });
  const save = useAction((v: Record<string, string>) => api.patch(`/inquiries/${i?.id}`, { status: v.status, assigneeId: v.assigneeId || null, quoteTaka: v.quote === "" ? null : Number(v.quote), notes: v.notes || null }), { refresh: ["inquiries"], done: "Saved." });
  const remove = useAction(() => api.del(`/inquiries/${i?.id}`), { refresh: ["inquiries"], done: "Inquiry deleted." });
  if (!i) return <Empty title="Pick an inquiry">Everything they asked for, who is handling it, and the quote you sent.</Empty>;
  const details = Object.entries(i.details ?? {});
  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl">
          Inquiry <span className="fig">{i.number}</span>
        </h2>
        <Chip tone={i.type === "corporate" ? "ink" : "line"}>{i.type === "corporate" ? "Company" : "Customer"}</Chip>
      </div>
      <Facts
        items={[
          ["Name", i.company ? `${i.name}, ${i.company}` : i.name],
          i.phone ? ["Phone", <a key="p" className="fig" href={`tel:${i.phone}`}>{i.phone}</a>] : null,
          i.email ? ["Email", <a key="e" href={`mailto:${i.email}`}>{i.email}</a>] : null,
          i.products ? ["Products", i.products] : null,
          i.quantity ? ["Quantity", num(i.quantity)] : null,
          i.budgetPaisa ? ["Budget", money(i.budgetPaisa)] : null,
          i.neededBy ? ["Needed by", day(i.neededBy)] : null,
          ["From", `${SOURCE[i.source] ?? i.source}, ${stamp(i.createdAt)}`],
          ...details.map(([k, v]) => [k, String(v)] as const),
        ]}
      />
      <blockquote className="rounded-card bg-cotton p-3 text-sm whitespace-pre-wrap shadow-edge">{i.message}</blockquote>
      {editable ? (
        <Form key={`${i.id}-${i.status}`} onSubmit={(v) => save.run(v)}>
          <FieldRow>
            <SelectField label="Status" name="status" defaultValue={i.status} options={STATUS.map(([k, l]) => [k, l])} />
            <SelectField key={members.data ? "ready" : "wait"} label="Handled by" name="assigneeId" placeholder="Nobody yet" defaultValue={i.assigneeId ?? ""} options={members.data?.members.map((m) => [m.userId, m.name])} />
          </FieldRow>
          <TextField label={`Quote ${currencySymbol()}`} name="quote" type="number" min="0" step="0.01" defaultValue={toTaka(i.quoteAmountPaisa)} placeholder="What you offered" />
          <TextareaField label="Notes" name="notes" defaultValue={i.notes ?? ""} placeholder="What you discussed" />
          <Actions>
            <Button type="submit" size="sm" busy={save.busy}>
              Save
            </Button>
            {i.phone && (
              <ButtonLink size="sm" variant="quiet" target="_blank" rel="noopener" href={waLink(i.phone, `Hi ${i.name.split(" ")[0]}, thanks for your inquiry #${i.number}. `)}>
                WhatsApp
              </ButtonLink>
            )}
            {i.phone && can("calls", "edit") && (
              <Button size="sm" variant="plain" icon="i-phone" onClick={() => dial(i.phone, i.contactId, i.name)}>
                Call
              </Button>
            )}
            {flag("delete") && (
              <Button
                size="sm"
                variant="plain"
                busy={remove.busy}
                onClick={async () => {
                  if (!(await confirmAction(`Delete inquiry ${i.number}?`, { action: "Delete", danger: true }))) return;
                  if ((await remove.run()) !== undefined) router.replace(back, { scroll: false });
                }}
              >
                Delete
              </Button>
            )}
          </Actions>
        </Form>
      ) : (
        <p className="flex items-center gap-2 text-sm">
          <InquiryStatus status={i.status} />
          {i.assignee && `Handled by ${i.assignee}`}
        </p>
      )}
    </div>
  );
}

function NewInquiryDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [type, setType] = useState<Inquiry["type"]>("customer");
  const add = useAction(
    ({ quantity, budget, ...v }: Record<string, string>) =>
      api.post<Inquiry>("/inquiries", { type, ...Object.fromEntries(Object.entries(v).filter(([, x]) => x)), ...(quantity ? { quantity: Number(quantity) } : {}), ...(budget ? { budgetTaka: Number(budget) } : {}) }),
    { refresh: ["inquiries"], done: (i) => `Inquiry ${i.number} added.` },
  );
  return (
    <Modal title="Add an inquiry" onClose={onClose}>
      <Form
        onSubmit={async (v) => {
          const i = await add.run(v);
          if (!i) return;
          onClose();
          router.push(`/inquiries/${i.id}`, { scroll: false });
        }}
      >
        <Segmented
          label="From"
          small
          value={type}
          onChange={setType}
          options={[
            ["customer", "A customer"],
            ["corporate", "A company"],
          ]}
        />
        <FieldRow>
          <TextField label="Name" name="name" required maxLength={100} />
          {type === "corporate" ? <TextField label="Company" name="company" maxLength={120} /> : <TextField label="Phone" name="phone" inputMode="tel" maxLength={30} />}
        </FieldRow>
        <FieldRow>
          {type === "corporate" && <TextField label="Phone" name="phone" inputMode="tel" maxLength={30} />}
          <TextField label="Email" name="email" type="email" />
          <SelectField
            label="Came from"
            name="source"
            options={[
              ["phone", "Phone call"],
              ["chat", "Chat"],
              ["email", "Email"],
              ["manual", "Other"],
            ]}
          />
        </FieldRow>
        <TextField label="Products they want" name="products" maxLength={500} placeholder="200 printed T-shirts" />
        <FieldRow cols={3}>
          <TextField label="Quantity" name="quantity" type="number" min="1" />
          <TextField label={`Budget ${currencySymbol()}`} name="budget" type="number" min="0" step="0.01" />
          <TextField label="Needed by" name="neededBy" type="date" />
        </FieldRow>
        <TextareaField label="Details" name="message" required minLength={2} maxLength={3000} placeholder="What exactly they asked for" />
        <Actions>
          <Button type="submit" busy={add.busy}>
            Add inquiry
          </Button>
        </Actions>
      </Form>
    </Modal>
  );
}

function WebsiteFormDialog({ onClose }: { onClose: () => void }) {
  const { can } = useSession();
  const sites = useApi<{ id: string; url: string }[]>("/sites");
  const site = sites.data?.[0];
  return (
    <Modal title="An inquiry form for your website" size="sm" onClose={onClose}>
      <p className="text-sm">Customers and companies can send you a detailed request from your website. It lands here and you get a notification.</p>
      {site && (
        <p className="text-sm">
          Ready-made page:{" "}
          <a href={`${site.url}/inquiry`} target="_blank" rel="noopener" className="fig wrap-anywhere">
            {site.url.replace(/^https?:\/\//, "")}/inquiry
          </a>
        </p>
      )}
      {!sites.isPending && <Note>{site ? "Or add the Inquiry form block to any page in the website builder: choose whether it asks for company, quantity, budget and date." : "Make your website first in Website. Every site gets an inquiry page."}</Note>}
      {can("website") && (
        <Actions>
          <ButtonLink size="sm" variant="quiet" href="/website">
            Open the website builder
          </ButtonLink>
        </Actions>
      )}
    </Modal>
  );
}
