"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Tag, TAG_COLORS } from "@/components/ui/chip";
import { Check, Form, Input, Segmented, Select } from "@/components/ui/form";
import { Actions, Modal } from "@/components/ui/modal";
import { Note } from "@/components/ui/page";
import { api } from "@/lib/api";
import { titleCase } from "@/lib/format";
import { useAction, useApi } from "@/lib/query";
import type { ConversationLabel, ConversationRow, TagDef } from "@/lib/types";

export const STAGES = [
  ["CUSTOMER", "Customer"],
  ["LEAD", "Lead"],
  ["ORDER", "Order placed"],
] as const satisfies readonly (readonly [ConversationLabel, string])[];
export const stageLabel = (label: string) => STAGES.find(([k]) => k === label)?.[1] ?? label;

export const useTags = () => useApi<TagDef[]>("/tags", { staleTime: 60_000 });

/** A chat's tag in the colour the shop gave it. */
export function ChatTag({ name }: { name: string }) {
  const { data } = useTags();
  return <Tag color={data?.find((t) => t.name === name)?.color}>{name}</Tag>;
}

type Chat = Pick<ConversationRow, "id" | "name" | "label" | "tags">;

/** Is this person a customer, a lead, or have they ordered? */
export function StagePicker({ chat, disabled }: { chat: Chat; disabled?: boolean }) {
  const save = useAction(
    async (label: ConversationLabel) => {
      if (label === "LEAD") await api.post(`/conversations/${chat.id}/lead`);
      await api.patch(`/conversations/${chat.id}`, { label });
    },
    { refresh: ["conversations", "leads"], done: (_r, l) => (l === "LEAD" ? `${chat.name} is a lead now, and is in Leads.` : l === "ORDER" ? `${chat.name} marked as order placed.` : `${chat.name} marked as a customer.`) },
  );
  return <Segmented label="Customer stage" small full options={STAGES} value={chat.label} disabled={disabled || save.busy} onChange={(label) => save.run(label)} />;
}

export function TagDialog({ chat, onClose }: { chat: Chat; onClose: () => void }) {
  const tags = useTags();
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set(chat.tags));
  const toggle = (name: string, on: boolean) =>
    setChosen((c) => {
      const next = new Set(c);
      if (on) next.add(name);
      else next.delete(name);
      return next;
    });
  const add = useAction((name: string, color: string) => api.post<TagDef>("/tags", { name, color }), { refresh: ["tags"] });
  const save = useAction(() => api.patch(`/conversations/${chat.id}`, { tags: [...chosen] }), { refresh: ["conversations", "tags"], done: "Tags saved." });
  return (
    <Modal title={`Tags for ${chat.name}`} size="sm" onClose={onClose}>
      <Note>Tags help you find chats later: filter the inbox by any tag.</Note>
      <StagePicker chat={chat} />
      <div className="flex flex-wrap gap-2">
        {tags.data?.map((t) => (
          <Check key={t.id} checked={chosen.has(t.name)} onChange={(e) => toggle(t.name, e.target.checked)}>
            <Tag color={t.color}>{t.name}</Tag>
          </Check>
        ))}
      </div>
      <Form
        className="flex gap-2"
        onSubmit={async (v, form) => {
          if (!v.name) return;
          const t = await add.run(v.name, v.color);
          if (!t) return;
          toggle(t.name, true);
          form.reset();
        }}
      >
        <Input name="name" aria-label="New tag" maxLength={40} placeholder="New tag, e.g. Eid order" className="min-w-0 flex-1" />
        <Select name="color" aria-label="Colour" className="w-28" options={TAG_COLORS.map((c) => [c, titleCase(c)])} />
        <Button type="submit" size="sm" variant="quiet" busy={add.busy}>
          Add
        </Button>
      </Form>
      <Actions>
        <Button busy={save.busy} onClick={async () => (await save.run()) !== undefined && onClose()}>
          Save tags
        </Button>
      </Actions>
    </Modal>
  );
}
