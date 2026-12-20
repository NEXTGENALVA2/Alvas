"use client";

import { useState } from "react";
import { Button, IconButton } from "@/components/ui/button";
import { Chip, type Tone } from "@/components/ui/chip";
import { confirmAction } from "@/components/ui/confirm";
import { FileDrop } from "@/components/ui/file-drop";
import { Form, Segmented, TextareaField, TextField } from "@/components/ui/form";
import { Loaded } from "@/components/ui/loaded";
import { Actions, Modal } from "@/components/ui/modal";
import { SectionHead } from "@/components/ui/page";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { ago } from "@/lib/format";
import { useAction, useApi } from "@/lib/query";

interface Source {
  id: string;
  title: string;
  type: "CATALOG" | "TEXT" | "WEBSITE" | "FILE";
  status: "SYNCED" | "PENDING" | "INDEXING" | "INDEXED" | "FAILED" | (string & {});
  detail?: string;
  url?: string | null;
  error?: string | null;
  updatedAt: string | null;
}
const TYPE = { CATALOG: "From Inventory", TEXT: "Text", WEBSITE: "Web page", FILE: "File" };
const STATUS: Record<string, readonly [string, Tone]> = { SYNCED: ["Always up to date", "ok"], INDEXED: ["Ready", "ok"], PENDING: ["Waiting to be read", "line"], INDEXING: ["Reading now", "line"], FAILED: ["Couldn't read it", "bad"] };
const reading = (s: Source) => s.status === "PENDING" || s.status === "INDEXING";

/** What the AI can look things up in, besides the product list. */
export function Knowledge({ editable }: { editable: boolean }) {
  // Look again every few seconds while something is being read.
  const sources = useApi<Source[]>("/ai/knowledge", { refetchInterval: (all) => (all?.some((s) => reading(s) && s.updatedAt && Date.now() - Date.parse(s.updatedAt) < 120_000) ? 3000 : false) });
  const [adding, setAdding] = useState(false);
  const reread = useAction((id: string) => api.post(`/ai/knowledge/${id}/reindex`), { refresh: ["ai"], done: "Reading it again." });
  const remove = useAction((id: string) => api.del(`/ai/knowledge/${id}`), { refresh: ["ai"], done: "Removed." });
  return (
    <section className="grid gap-3">
      <SectionHead
        title="What the AI knows"
        actions={
          editable && (
            <Button size="sm" variant="quiet" icon="i-plus" onClick={() => setAdding(true)}>
              Add
            </Button>
          )
        }
      />
      <Loaded query={sources}>
        {(all) => (
          <ul className="grid">
            {all.map((s) => {
              const [label, tone] = STATUS[s.status] ?? [s.status, "line"];
              return (
                <li key={s.id} className="flex items-center gap-3 border-b border-rule py-2.5 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium wrap-anywhere">{s.title}</p>
                    <p className="text-xs text-muted">
                      {s.detail ?? TYPE[s.type]}
                      {s.updatedAt && !reading(s) && `, read ${ago(s.updatedAt)}`}
                    </p>
                    {s.error && <p className="text-xs text-error">{s.error}</p>}
                  </div>
                  <Chip tone={tone}>{label}</Chip>
                  {editable && s.id !== "catalog" && (
                    <span className="-mr-2 flex">
                      {s.type === "WEBSITE" && (
                        <Button size="sm" variant="plain" busy={reread.busyOn(s.id)} onClick={() => reread.run(s.id)}>
                          Read again
                        </Button>
                      )}
                      <IconButton icon="i-trash" size={16} label={`Remove ${s.title}`} busy={remove.busyOn(s.id)} onClick={async () => (await confirmAction(`Remove ${s.title}?`, { body: "The AI stops using it.", action: "Remove", danger: true })) && void remove.run(s.id)} />
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Loaded>
      {adding && <AddKnowledge onClose={() => setAdding(false)} />}
    </section>
  );
}

type Kind = "TEXT" | "WEBSITE" | "FILE";
function AddKnowledge({ onClose }: { onClose: () => void }) {
  const [kind, setKind] = useState<Kind>("TEXT");
  const [file, setFile] = useState<File | null>(null);
  const add = useAction((v: Record<string, string>) => (kind === "FILE" && file ? api.upload("/ai/knowledge/upload", file) : api.post("/ai/knowledge", kind === "TEXT" ? { type: kind, title: v.title, content: v.content } : { type: kind, title: v.title, url: v.url })), { refresh: ["ai"], done: "Added. The AI is reading it." });
  return (
    <Modal title="Add what the AI should know" size="md" onClose={onClose}>
      <Segmented
        label="Kind"
        className="justify-self-start"
        value={kind}
        onChange={setKind}
        options={[
          ["TEXT", "Text"],
          ["WEBSITE", "Web page"],
          ["FILE", "File"],
        ]}
      />
      <Form
        onSubmit={async (v) => {
          if (kind === "FILE" && !file) return toast("Pick a file.");
          if ((await add.run(v)) !== undefined) onClose();
        }}
      >
        {kind !== "FILE" && <TextField label="Name" name="title" required placeholder="For example: Return policy" />}
        {kind === "TEXT" && <TextareaField label="Text" name="content" rows={8} required placeholder="Paste your return policy, warranty terms, size chart, shop hours..." />}
        {kind === "WEBSITE" && <TextField label="Page address" name="url" type="url" required placeholder="https://yourshop.com/return-policy" help="The AI reads the page now, and again when you press Read again." />}
        {kind === "FILE" && (
          <>
            <FileDrop label="Drop a file here, or click to choose one" accept=".txt,.md,.csv,.json" file={file} onFile={setFile} />
            <p className="text-xs text-muted">.txt, .md, .csv or .json. For a PDF, copy its text into Text.</p>
          </>
        )}
        <Actions>
          <Button type="submit" busy={add.busy}>
            Add
          </Button>
        </Actions>
      </Form>
    </Modal>
  );
}
