"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, IconButton } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm";
import { FieldRow, Form, Select, TextareaField, TextField } from "@/components/ui/form";
import { Loaded } from "@/components/ui/loaded";
import { Menu, MenuButton, MenuLink } from "@/components/ui/menu";
import { Actions, Modal } from "@/components/ui/modal";
import { Page, PageHead } from "@/components/ui/page";
import { toast } from "@/components/ui/toast";
import { UrlSearch } from "@/components/ui/url-search";
import { ChannelBadge } from "@/features/channels/platforms";
import { api, withQuery } from "@/lib/api";
import { ago, num } from "@/lib/format";
import { useUrlState } from "@/lib/hooks";
import { useAction, useApi } from "@/lib/query";
import { useSession } from "@/lib/session";

type Stage = "NEW" | "CONTACTED" | "QUALIFIED" | "WON" | "LOST";
interface Lead {
  id: string;
  name: string;
  contactId: string;
  conversationId: string | null;
  channel: string | null;
  source: string | null;
  stage: Stage;
  owner: string;
  note: string | null;
  updatedAt: string;
}
const STAGES = [
  ["NEW", "New"],
  ["CONTACTED", "Contacted"],
  ["QUALIFIED", "Qualified"],
  ["WON", "Won"],
  ["LOST", "Lost"],
] as const;
const stageLabel = (s: Stage) => STAGES.find(([k]) => k === s)?.[1] ?? s;

/** People who asked but have not bought yet, as a board with a column per stage. */
export function LeadsScreen() {
  const url = useUrlState();
  const { can } = useSession();
  const editable = can("customers", "edit");
  const board = useApi<{ stages: { stage: Stage; items: Lead[] }[] }>(withQuery("/leads", { q: url.get("q") }), { keep: true });
  const [adding, setAdding] = useState(false);
  const [dragging, setDragging] = useState<Lead | null>(null);
  const [over, setOver] = useState<Stage | null>(null);
  const move = useAction((lead: Lead, stage: Stage) => api.patch(`/leads/${lead.id}`, { stage }), { refresh: ["leads"] });
  const moveTo = async (lead: Lead, stage: Stage) => {
    if (lead.stage === stage || (await move.run(lead, stage)) === undefined) return;
    toast(`${lead.name} moved to ${stageLabel(stage)}.`, () => void move.run({ ...lead, stage }, lead.stage));
  };
  return (
    <Page wide>
      <PageHead
        title="Leads"
        actions={
          <>
            <UrlSearch label="Search leads" placeholder="Search by name" className="w-56 max-sm:w-full" />
            {editable && (
              <Button size="sm" icon="i-plus" onClick={() => setAdding(true)}>
                Add a lead
              </Button>
            )}
          </>
        }
      >
        People who asked but have not bought yet. The AI adds them from chats and comments. Drag a card, or pick the stage on it.
      </PageHead>
      <Loaded query={board}>
        {({ stages }) => (
          <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 lg:mx-0 lg:px-0 2xl:grid 2xl:grid-cols-5">
            {stages.map(({ stage, items }) => (
              <section
                key={stage}
                aria-label={stageLabel(stage)}
                data-over={over === stage || undefined}
                className="grid min-h-60 w-72 shrink-0 snap-start content-start gap-2 rounded-card bg-paper-2 p-2 transition-colors data-over:bg-paper-3 2xl:w-auto"
                onDragOver={(e) => {
                  if (!dragging) return;
                  e.preventDefault();
                  setOver(stage);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setOver(null);
                  if (dragging) void moveTo(dragging, stage);
                }}
              >
                <h2 className="flex items-center justify-between px-2 py-1 text-sm">
                  {stageLabel(stage)}
                  <span className="fig text-xs text-muted">{num(items.length)}</span>
                </h2>
                {items.map((l) => (
                  <LeadCard key={l.id} lead={l} editable={editable} onMove={(s) => moveTo(l, s)} onDrag={setDragging} />
                ))}
                {!items.length && <p className="px-2 py-4 text-sm text-muted">No leads here.</p>}
              </section>
            ))}
          </div>
        )}
      </Loaded>
      {adding && <NewLeadDialog onClose={() => setAdding(false)} />}
    </Page>
  );
}

function LeadCard({ lead: l, editable, onMove, onDrag }: { lead: Lead; editable: boolean; onMove: (stage: Stage) => void; onDrag: (lead: Lead | null) => void }) {
  const { flag } = useSession();
  const remove = useAction(() => api.del(`/leads/${l.id}`), { refresh: ["leads"], done: `${l.name} removed from Leads.` });
  return (
    <article draggable={editable} onDragStart={() => onDrag(l)} onDragEnd={() => onDrag(null)} className="grid gap-2 rounded-input bg-cotton p-3 shadow-stock lg:cursor-grab lg:active:cursor-grabbing">
      <div className="flex items-start justify-between gap-2">
        <h3 className="min-w-0 pt-1 text-sm font-semibold wrap-anywhere">
          {l.conversationId ? (
            <Link href={`/messages/${l.conversationId}`} className="no-underline hover:underline">
              {l.name}
            </Link>
          ) : (
            l.name
          )}
        </h3>
        {(l.conversationId || (editable && flag("delete"))) && (
          <Menu trigger={(p) => <IconButton icon="i-more" size={16} label={`More for ${l.name}`} className="-mt-1 -mr-1 size-9 lg:size-7" {...p} />}>
            {(close) => (
              <>
                {l.conversationId && <MenuLink href={`/messages/${l.conversationId}`}>Open the chat</MenuLink>}
                {editable && flag("delete") && (
                  <MenuButton
                    danger
                    onClick={async () => {
                      close();
                      if (await confirmAction(`Remove ${l.name} from Leads?`, { body: "The customer and their chat stay.", action: "Remove", danger: true })) void remove.run();
                    }}
                  >
                    Remove from Leads
                  </MenuButton>
                )}
              </>
            )}
          </Menu>
        )}
      </div>
      {l.note && <p className="line-clamp-3 text-sm text-ink-2">{l.note}</p>}
      <p className="flex items-center justify-between gap-2 text-xs text-muted">
        {l.channel ? <ChannelBadge type={l.channel} /> : <span>{l.source ?? "Added by hand"}</span>}
        <span className="text-right">
          {l.owner}, {ago(l.updatedAt)}
        </span>
      </p>
      {editable && <Select small aria-label={`Stage for ${l.name}`} value={l.stage} options={STAGES} onChange={(e) => onMove(e.target.value as Stage)} />}
    </article>
  );
}

function NewLeadDialog({ onClose }: { onClose: () => void }) {
  const add = useAction((v: Record<string, string>) => api.post("/leads", Object.fromEntries(Object.entries(v).filter(([, x]) => x))), { refresh: ["leads"], done: (_r, v) => `${v.name} added to Leads.` });
  return (
    <Modal title="Add a lead" size="sm" onClose={onClose}>
      <Form onSubmit={async (v) => (await add.run(v)) !== undefined && onClose()}>
        <FieldRow>
          <TextField label="Name" name="name" required maxLength={100} />
          <TextField label="Phone" name="phone" inputMode="tel" />
        </FieldRow>
        <TextField label="Where they came from" name="source" placeholder="Trade fair, a friend, a call" />
        <TextareaField label="What they want" name="note" />
        <Actions>
          <Button type="submit" busy={add.busy}>
            Add lead
          </Button>
        </Actions>
      </Form>
    </Modal>
  );
}
