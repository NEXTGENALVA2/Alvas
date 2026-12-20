"use client";

import { useState } from "react";
import { Button, TextButton } from "@/components/ui/button";
import { Avatar } from "@/components/ui/chip";
import { Form, SelectField, TextareaField } from "@/components/ui/form";
import { Facts, SectionHead, Skeleton } from "@/components/ui/page";
import { ChannelBadge } from "@/features/channels/platforms";
import { ChatOrders } from "@/features/orders/links";
import { api } from "@/lib/api";
import { ago, dayYear, money, num } from "@/lib/format";
import { useAction, useApi } from "@/lib/query";
import { useSession } from "@/lib/session";
import type { Conversation, Members } from "@/lib/types";
import { ChatTag, StagePicker } from "./tags";

/** Everything the shop knows about the person in this chat. */
export function ChatDetails({ chat: c, editable, onTags, onNewOrder }: { chat: Conversation; editable: boolean; onTags: () => void; onNewOrder: () => void }) {
  const { can } = useSession();
  const members = useApi<Members>("/workspace/members", { staleTime: 5 * 60_000 });
  const k = c.contact;
  const nameOf = (id: string | null) => members.data?.members.find((m) => m.userId === id)?.name;
  const assign = useAction((assigneeId: string | null) => api.patch(`/conversations/${c.id}`, { assigneeId }), { refresh: ["conversations"], done: (_r, id) => (id ? `Assigned to ${nameOf(id)}.` : "Unassigned.") });
  const note = useAction((text: string) => api.post(`/contacts/${k.id}/notes`, { text }), { refresh: ["conversations"], done: "Note saved for the team." });
  const insight = useAction(() => api.post(`/contacts/${k.id}/insight`), { refresh: ["conversations"] });
  return (
    <div className="grid content-start gap-5 p-5 [&>section+section]:border-t [&>section+section]:border-rule [&>section+section]:pt-5">
      <section className="grid gap-3">
        <div className="flex items-center gap-3">
          <Avatar name={c.name} size="lg" />
          <div className="min-w-0">
            <h2 className="truncate text-lg">{c.name}</h2>
            <p className="text-xs text-muted">{k.address || "No address yet"}</p>
          </div>
        </div>
        <ChannelBadge type={c.channel} name={c.page} />
        <StagePicker chat={c} disabled={!editable} />
        <div className="flex flex-wrap items-center gap-1.5">
          {c.tags.map((t) => (
            <ChatTag key={t} name={t} />
          ))}
          {editable && (
            <TextButton className="text-xs" onClick={onTags}>
              {c.tags.length ? "Edit tags" : "Add tags"}
            </TextButton>
          )}
        </div>
      </section>
      {can("orders") && <ChatOrders chat={c} editable={editable && can("orders", "edit")} onNew={onNewOrder} />}
      <section className="grid gap-3">
        <SectionHead as="h3" title="Contact 360" />
        <Facts
          items={[
            ["Phone", k.phone ? <a key="p" className="fig" href={`tel:${k.phone}`}>{k.phone}</a> : "Not shared yet"],
            k.email ? ["Email", k.email] : null,
            k.source ? ["Source", k.source] : null,
            ["Messages", num(k.messages)],
            ["Orders", num(k.orders)],
            ["First contact", dayYear(k.firstContactAt)],
            ["Lifetime value", money(k.lifetimePaisa)],
          ]}
        />
      </section>
      <section className="grid gap-3">
        <SelectField label="Assigned to" id="assignee" placeholder={c.ai ? "AI, with a teammate as backup" : "Unassigned"} value={c.assigneeId ?? ""} disabled={!editable || assign.busy} onChange={(e) => assign.run(e.target.value || null)} options={members.data?.members.map((m) => [m.userId, m.name])} />
        {editable && <NoteForm busy={note.busy} save={(text) => note.run(text)} />}
        {c.notes.length > 0 && (
          <ul className="grid gap-2">
            {c.notes.map((n) => (
              <li key={n.id} className="rounded-card bg-accent/10 px-3 py-2 text-sm">
                <p className="whitespace-pre-wrap">{n.text}</p>
                <p className="mt-1 text-xs text-muted">
                  {nameOf(n.authorId) ?? "Team"}, {ago(n.createdAt)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="grid gap-2">
        <SectionHead
          as="h3"
          title="AI insights"
          actions={
            editable && (
              <Button size="sm" variant="quiet" busy={insight.busy} onClick={() => insight.run()}>
                {k.insight ? "Write again" : "Generate"}
              </Button>
            )
          }
        />
        {insight.busy ? <Skeleton /> : <p className="text-sm text-ink-2">{k.insight || "No insight yet. The AI can sum up what this customer wants and how to help them."}</p>}
      </section>
    </div>
  );
}

function NoteForm({ busy, save }: { busy: boolean; save: (text: string) => Promise<unknown> }) {
  const [text, setText] = useState("");
  return (
    <Form onSubmit={async () => text.trim() && (await save(text.trim())) !== undefined && setText("")} className="gap-2">
      <TextareaField label="Note for the team" rows={2} placeholder="Only your team sees this" value={text} onChange={(e) => setText(e.target.value)} />
      {text.trim() && (
        <Button type="submit" size="sm" variant="quiet" busy={busy} className="justify-self-start">
          Save note
        </Button>
      )}
    </Form>
  );
}
