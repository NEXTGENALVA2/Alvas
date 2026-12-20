"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm";
import { Check, FieldRow, Form, TextareaField, TextField } from "@/components/ui/form";
import { Actions, Modal } from "@/components/ui/modal";
import { api } from "@/lib/api";
import { useAction } from "@/lib/query";
import { useSession } from "@/lib/session";
import type { BuilderKit, Site, SitePage } from "./types";

type Update = (change: (s: Site) => Site) => void;

/** Title, address, menu and how the page looks in Google and Facebook. */
export function PageSettings({ site, page, update, goTo }: { site: Site; page: SitePage; update: Update; goTo: (pageId: string) => void }) {
  const { flag } = useSession();
  const home = page.path === "/";
  const path = `/sites/${site.id}/pages/${page.id}`;
  const save = useAction(
    (v: Record<string, string>) =>
      api.patch<SitePage>(path, { title: v.title, ...(home ? {} : { path: v.path }), showInNav: v.showInNav === "on", seoTitle: v.seoTitle || null, seoDescription: v.seoDescription || null, ogImage: v.ogImage || null }),
    { done: "Page saved." },
  );
  const copy = useAction(() => api.post<SitePage>(`${path}/duplicate`), { done: (p) => `Copy made at ${p.path}. It is hidden from the menu.` });
  const remove = useAction(() => api.del(path), { done: "Page deleted." });
  return (
    <details className="rounded-card border border-rule-2 px-3">
      <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium">Page settings and SEO</summary>
      <Form
        className="pb-3"
        onSubmit={async (v) => {
          const saved = await save.run(v);
          // Only the settings: the blocks in the answer may be older than the ones on screen.
          if (saved) update((s) => ({ ...s, pages: s.pages.map((p) => (p.id === page.id ? { ...saved, blocks: p.blocks } : p)) }));
        }}
      >
        <TextField label="Title" name="title" required maxLength={60} defaultValue={page.title} />
        <TextField label="Address" name="path" required disabled={home} defaultValue={page.path} pattern="/[a-z0-9\-]+" title="Starts with / and has small letters, numbers and dashes" help={home ? "The home page always lives here." : undefined} />
        <Check name="showInNav" defaultChecked={page.showInNav}>
          Show in the menu
        </Check>
        <TextField label="Title in Google" name="seoTitle" maxLength={70} defaultValue={page.seoTitle ?? ""} placeholder={home ? site.name : `${page.title}, ${site.name}`} />
        <TextareaField label="Description in Google" name="seoDescription" rows={3} maxLength={170} defaultValue={page.seoDescription ?? ""} help="One or two sentences shown under the link. Left empty, the first text on the page is used." />
        <TextField label="Picture when shared" name="ogImage" inputMode="url" maxLength={500} defaultValue={page.ogImage ?? ""} placeholder="https://…" help="Shown on Facebook and WhatsApp. Left empty, the first picture on the page is used." />
        <Actions>
          <Button type="submit" size="sm" variant="quiet" busy={save.busy}>
            Save page
          </Button>
          <Button
            size="sm"
            variant="plain"
            icon="i-copy"
            busy={copy.busy}
            onClick={async () => {
              const p = await copy.run();
              if (!p) return;
              update((s) => ({ ...s, pages: [...s.pages, p] }));
              goTo(p.id);
            }}
          >
            Duplicate
          </Button>
          {!home && flag("delete") && (
            <Button
              size="sm"
              variant="plain"
              className="text-error"
              onClick={async () => {
                if (!(await confirmAction(`Delete the page "${page.title}"?`, { body: "This cannot be undone.", action: "Delete page", danger: true }))) return;
                if ((await remove.run()) === undefined) return;
                goTo(site.pages.find((p) => p.path === "/")?.id ?? "");
                update((s) => ({ ...s, pages: s.pages.filter((p) => p.id !== page.id) }));
              }}
            >
              Delete page
            </Button>
          )}
        </Actions>
      </Form>
    </details>
  );
}

export function NewPageDialog({ site, kit, update, goTo, onClose }: { site: Site; kit: BuilderKit; update: Update; goTo: (pageId: string) => void; onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [typed, setTyped] = useState<string | null>(null);
  const words = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const path = typed ?? (title ? `/${words || `page-${site.pages.length + 1}`}` : "");
  const add = useAction((template: string) => api.post<SitePage>(`/sites/${site.id}/pages`, { title: title.trim(), path, template }), { done: (p) => `${p.title} added at ${p.path}.` });
  return (
    <Modal title="New page" onClose={onClose}>
      <Form
        onSubmit={async (v) => {
          const p = await add.run(v.template);
          if (!p) return;
          update((s) => ({ ...s, pages: [...s.pages, p] }));
          goTo(p.id);
          onClose();
        }}
      >
        <fieldset className="grid gap-2">
          <legend className="mb-1.5 text-sm font-medium text-ink-2">Start from</legend>
          {kit.pageTemplates.map((t, i) => (
            <Check key={t.key} type="radio" name="template" value={t.key} defaultChecked={i === 0} help={t.description}>
              {t.name}
            </Check>
          ))}
        </fieldset>
        <FieldRow>
          <TextField label="Page name" required maxLength={60} autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Eid offer" />
          <TextField label="Address" required value={path} onChange={(e) => setTyped(e.target.value)} pattern="/[a-z0-9\-]+" title="Starts with / and has small letters, numbers and dashes" placeholder="/eid-offer" />
        </FieldRow>
        <Actions>
          <Button type="submit" busy={add.busy}>
            Add page
          </Button>
        </Actions>
      </Form>
    </Modal>
  );
}
