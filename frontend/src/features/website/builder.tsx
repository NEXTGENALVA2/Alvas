"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, IconButton } from "@/components/ui/button";
import { Segmented, Select } from "@/components/ui/form";
import { Icon } from "@/components/ui/icon";
import { Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useUrlState } from "@/lib/hooks";
import { useAction, useCache } from "@/lib/query";
import { BlockFields } from "./block-fields";
import { BlockLibrary, PageBlocks, type Drag } from "./block-list";
import { DesignImport } from "./design-import";
import { NewPageDialog, PageSettings } from "./page-settings";
import { Preview, type Device } from "./preview";
import { SiteForm, ThemeForm, Visitors } from "./site-settings";
import type { Block, BuilderKit, Site, SitePage, Theme } from "./types";
import { useAutosave, useBlocks } from "./use-blocks";

type Tab = "page" | "add" | "design" | "site" | "visits";
const DEVICES = [
  ["desktop", "Computer"],
  ["phone", "Phone"],
] as const;
const STATUS = { saved: "Draft saved", saving: "Saving…", failed: "Not saved" };

/** Edit one page: blocks and settings on the left, the page itself on the right. Keyed by page, so switching starts fresh. */
export function Builder({ site, page, kit, editable }: { site: Site; page: SitePage; kit: BuilderKit; editable: boolean }) {
  const router = useRouter();
  const cache = useCache();
  const { href } = useUrlState();
  const b = useBlocks(page.blocks);
  const [theme, setTheme] = useState<Theme>(site.theme);
  const [tab, setTab] = useState<Tab>(editable ? "page" : "visits");
  const [device, setDevice] = useState<Device>("desktop");
  /** On small screens the editor and the preview take turns. */
  const [side, setSide] = useState<"edit" | "preview">(editable ? "edit" : "preview");
  const [drag, setDrag] = useState<Drag>(null);
  const [dialog, setDialog] = useState<"page" | "import" | null>(null);

  const update = (change: (s: Site) => Site) => cache.set<Site[]>("/sites", (list) => list.map((s) => (s.id === site.id ? change(s) : s)));
  const pageSave = useAutosave(
    b.blocks,
    (blocks: Block[]) => {
      // The cache first: opening this page again must show the newest blocks.
      update((s) => ({ ...s, unpublishedChanges: true, pages: s.pages.map((p) => (p.id === page.id ? { ...p, blocks } : p)) }));
      return api.patch(`/sites/${site.id}/pages/${page.id}`, { blocks });
    },
    900,
  );
  const themeSave = useAutosave(
    theme,
    (next: Theme) => {
      update((s) => ({ ...s, theme: next }));
      return api.patch(`/sites/${site.id}`, { theme: next });
    },
    700,
  );
  const status = pageSave.status === "failed" || themeSave.status === "failed" ? "failed" : pageSave.status === "saving" || themeSave.status === "saving" ? "saving" : "saved";

  const publish = useAction(
    async () => {
      await Promise.all([pageSave.flush(), themeSave.flush()]);
      return api.post<Site>(`/sites/${site.id}/publish`);
    },
    { done: "Published. Your website is live." },
  );

  const { undo, redo, select } = b;
  useEffect(() => {
    if (!editable) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "z") return;
      // In a text box the browser's own undo is what people expect.
      if (e.target instanceof HTMLElement && e.target.matches("input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea")) return;
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [editable, undo, redo]);

  const open = (id: string | null) => {
    select(id);
    setTab("page");
  };
  const add = (type: string, at?: number) => {
    const def = kit.blocks.find((d) => d.type === type);
    if (!def) return;
    b.insert(def, at);
    setTab("page");
    toast(`${def.label} added.`);
  };
  const goTo = (pageId: string) => router.replace(href({ page: pageId }), { scroll: false });
  const tabs: { key: Tab; label: string; count?: number }[] = editable
    ? [
        { key: "page", label: "This page", count: b.blocks.length },
        { key: "add", label: "Add" },
        { key: "design", label: "Design" },
        { key: "site", label: "Site" },
        { key: "visits", label: "Visits" },
      ]
    : [{ key: "visits", label: "Visits" }];

  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)]">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-rule bg-paper px-4 py-2">
        <div className="mr-1 min-w-0">
          <h1 className="truncate text-base leading-tight">{site.name}</h1>
          {site.publishedAt ? (
            <a href={site.url} target="_blank" rel="noopener" className="inline-flex max-w-60 items-center gap-1 text-xs text-muted">
              <span className="truncate">{site.url.replace(/^https?:\/\//, "")}</span>
              <Icon name="i-ext" size={12} />
            </a>
          ) : (
            <span className="text-xs text-muted">Not published yet</span>
          )}
        </div>
        <Select small className="w-auto max-w-48" aria-label="Page to edit" value={page.id} onChange={(e) => goTo(e.target.value)} options={site.pages.map((p) => [p.id, `${p.title} (${p.path})`] as const)} />
        {editable && (
          <>
            <Button size="sm" variant="plain" icon="i-plus" onClick={() => setDialog("page")}>
              New page
            </Button>
            <Button size="sm" variant="plain" icon="i-globe" className="max-xl:hidden" onClick={() => setDialog("import")}>
              Import a design
            </Button>
          </>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {editable && (
            <span className="flex">
              <IconButton icon="i-undo" size={16} label="Undo (Ctrl+Z)" disabled={!b.canUndo} onClick={b.undo} />
              <IconButton icon="i-redo" size={16} label="Redo (Ctrl+Shift+Z)" disabled={!b.canRedo} onClick={b.redo} />
            </span>
          )}
          <Segmented label="Preview size" small className="max-lg:hidden" options={DEVICES} value={device} onChange={setDevice} />
          {editable && (
            <>
              <span role="status" className={cn("text-xs", status === "failed" ? "text-error" : "text-muted")}>
                {STATUS[status]}
              </span>
              <Button
                size="sm"
                busy={publish.busy}
                disabled={Boolean(site.publishedAt) && !site.unpublishedChanges && status === "saved"}
                onClick={async () => {
                  const next = await publish.run();
                  if (next) update(() => next);
                }}
              >
                {!site.publishedAt ? "Publish" : site.unpublishedChanges || status !== "saved" ? "Publish changes" : "Published"}
              </Button>
            </>
          )}
        </div>
        <Segmented label="Show" full small className="lg:hidden" options={[["edit", editable ? "Edit" : "Visits"], ["preview", "Preview"]]} value={side} onChange={setSide} />
      </header>
      <div className="grid min-h-0 lg:grid-cols-[320px_minmax(0,1fr)] xl:grid-cols-[352px_minmax(0,1fr)]">
        <aside aria-label="Page editor" className={cn("flex min-h-0 flex-col border-r border-rule bg-paper", side === "preview" && "max-lg:hidden")}>
          <Tabs label="Editor" className="mx-0 shrink-0 border-b border-rule px-2 py-1.5 [&_button]:px-2.5" items={tabs} value={tab} onChange={setTab} />
          <div className="grid min-h-0 flex-1 content-start gap-6 overflow-y-auto overscroll-contain p-4 pb-10">
            {tab === "page" &&
              (b.selected ? (
                <BlockFields key={b.selected.id} block={b.selected} kit={kit} onChange={b.setProp} onBack={() => select(null)} onDuplicate={b.duplicate} onRemove={b.remove} />
              ) : (
                <>
                  <PageBlocks blocks={b.blocks} kit={kit} drag={drag} setDrag={setDrag} onOpen={open} onMove={b.move} onDrop={add} onAdd={() => setTab("add")} />
                  <PageSettings site={site} page={page} update={update} goTo={goTo} />
                </>
              ))}
            {tab === "add" && <BlockLibrary kit={kit} setDrag={setDrag} onAdd={(type) => add(type)} below={b.selected !== null} />}
            {tab === "design" && <ThemeForm theme={theme} onChange={setTheme} onImport={() => setDialog("import")} />}
            {tab === "site" && <SiteForm site={site} update={update} />}
            {tab === "visits" && <Visitors site={site} />}
          </div>
        </aside>
        <Preview
          className={cn(side === "edit" && "max-lg:hidden")}
          siteId={site.id}
          pageId={page.id}
          blocks={b.blocks}
          theme={theme}
          selected={b.selected?.id ?? null}
          device={device}
          onSelect={
            editable
              ? (id) => {
                  open(id);
                  setSide("edit");
                }
              : undefined
          }
          dropping={drag !== null && "type" in drag}
          onDrop={() => {
            if (drag && "type" in drag) add(drag.type);
            setDrag(null);
          }}
        />
      </div>
      {dialog === "page" && <NewPageDialog site={site} kit={kit} update={update} goTo={goTo} onClose={() => setDialog(null)} />}
      {dialog === "import" && (
        <DesignImport
          site={site}
          page={page}
          kit={kit}
          onClose={() => setDialog(null)}
          onApply={(design, mode) => {
            setTheme({ ...theme, ...design.theme });
            if (mode === "replace") b.replace(design.blocks);
            if (mode === "append") b.replace([...b.blocks, ...design.blocks]);
            setTab(mode === "theme" ? "design" : "page");
          }}
        />
      )}
    </div>
  );
}
