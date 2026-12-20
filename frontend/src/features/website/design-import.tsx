"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { confirmAction } from "@/components/ui/confirm";
import { FileDrop } from "@/components/ui/file-drop";
import { FieldRow, Form, SelectField, TextField } from "@/components/ui/form";
import { Actions, Modal } from "@/components/ui/modal";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { useAction } from "@/lib/query";
import { paletteOf, readImage, shrink } from "./design-image";
import { blockHint, FONTS, type Block, type BuilderKit, type Site, type SitePage, type Theme } from "./types";

interface Design {
  theme: Theme;
  blocks: Block[];
  summary: string;
  /** "claude" when the AI looked at the picture; otherwise only its colours were used. */
  provider: "claude" | "basic";
  source: { title: string | null; imageUrl: string | null };
}
type Mode = "replace" | "append" | "theme";
const PICTURES = "image/png,image/jpeg,image/webp,image/gif";
const MAX_MB = 15;

/** Turn a website, a Dribbble shot or a screenshot into this shop's own page. */
export function DesignImport({ site, page, kit, onApply, onClose }: { site: Site; page: SitePage; kit: BuilderKit; onApply: (design: Design, mode: Mode) => void; onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState("");
  const [answer, setAnswer] = useState<{ design: Design; picture: string | null } | null>(null);
  const take = (f: File) => {
    if (!PICTURES.includes(f.type) || !f.type) return toast("Use a PNG, JPG, WebP or GIF picture.");
    if (f.size > MAX_MB * 1024 * 1024) return toast(`That picture is over ${MAX_MB} MB.`);
    setFile(f);
    setUrl("");
  };
  const make = useAction(async (v: Record<string, string>) => {
    const ask = (body: object) => api.post<Design>(`/sites/${site.id}/design-import`, { kind: v.kind, notes: v.notes || undefined, ...body });
    if (file) {
      const picture = URL.createObjectURL(file);
      const img = await readImage(picture);
      return { picture, design: await ask({ imageBase64: shrink(img), mediaType: "image/jpeg", palette: paletteOf(img) }) };
    }
    const design = await ask({ url });
    if (!design.source.imageUrl) return { picture: null, design };
    // The picture is only for showing, and for its colours when the AI is off. Without it the design still works.
    const blob = await api.blob(`/sites/design-image?url=${encodeURIComponent(design.source.imageUrl)}`).catch(() => null);
    if (!blob) return { picture: null, design };
    const picture = URL.createObjectURL(blob);
    if (design.provider === "claude") return { picture, design };
    const again = await ask({ palette: paletteOf(await readImage(picture)) });
    return { picture, design: { ...again, source: design.source } };
  });
  const apply = async (mode: Mode) => {
    if (!answer) return;
    if (mode === "replace" && page.blocks.length && !(await confirmAction(`Replace the blocks on ${page.title}?`, { body: "You can undo it with Ctrl+Z.", action: "Replace" }))) return;
    onApply(answer.design, mode);
    onClose();
    toast(mode === "theme" ? "Colours applied." : "Design applied. Click any block to change its words and pictures.");
  };
  return (
    <Modal title="Import a design" size="lg" onClose={onClose}>
      <p className="text-sm text-ink-2">Found a website or a Dribbble shot you like? Paste its link or add a screenshot. Its colours, corners and order of sections are used to build this page from your own blocks and products. The words are written fresh for your shop; nothing is copied.</p>
      <Form
        onPaste={(e) => {
          const pasted = e.clipboardData.files[0];
          if (pasted) take(pasted);
        }}
        onSubmit={async (v) => {
          if (!url && !file) return toast("Paste a link or choose a picture.");
          setAnswer(null);
          setAnswer((await make.run(v)) ?? null);
        }}
      >
        <TextField
          label="Link"
          type="url"
          value={url}
          onChange={(e) => {
            setUrl(e.target.value.trim());
            setFile(null);
          }}
          placeholder="https://dribbble.com/shots/… or any website"
        />
        <FileDrop label="Or drop, paste or choose a screenshot" accept={PICTURES} file={file} onFile={take} />
        <FieldRow>
          <SelectField label="Make it a" name="kind" defaultValue={page.path === "/" ? "store" : "landing"} options={[["store", "Shop home page"], ["landing", "Landing page for one product"]]} />
          <TextField label="Notes" name="notes" maxLength={800} placeholder="Dark look, write in Bangla, focus on the Eid offer" />
        </FieldRow>
        <Actions>
          <Button type="submit" busy={make.busy}>
            {make.busy ? "Looking at the design" : "Make the design"}
          </Button>
        </Actions>
      </Form>
      {answer && <Proposal answer={answer} kit={kit} onUse={(mode) => void apply(mode)} />}
    </Modal>
  );
}

function Proposal({ answer: { design: d, picture }, kit, onUse }: { answer: { design: Design; picture: string | null }; kit: BuilderKit; onUse: (mode: Mode) => void }) {
  const colours = [
    ["Main", d.theme.primary],
    ["Background", d.theme.background],
    ["Text", d.theme.text],
  ];
  return (
    <section aria-live="polite" className="grid gap-4 border-t border-rule pt-4">
      <div className="grid gap-4 sm:grid-cols-[200px_minmax(0,1fr)]">
        {picture && <img src={picture} alt="The design you imported" className="max-h-64 w-full rounded-input bg-paper-3 object-cover object-top" />}
        <div className="grid content-start gap-3 text-sm">
          <p className="flex flex-wrap items-center gap-2">
            <Chip tone={d.provider === "claude" ? "ok" : "quiet"}>{d.provider === "claude" ? "Made by the AI" : "Colours only"}</Chip>
            {d.source.title && <span className="text-muted">{d.source.title}</span>}
          </p>
          <p>{d.summary}</p>
          <ul className="flex flex-wrap gap-x-4 gap-y-2 text-xs">
            {colours.map(([name, colour]) => (
              <li key={name} className="flex items-center gap-1.5">
                <i className="size-5 rounded-full shadow-edge" style={{ background: colour }} />
                {name} <span className="fig text-muted">{colour}</span>
              </li>
            ))}
            <li className="text-muted">
              {FONTS.find(([k]) => k === d.theme.font)?.[1]} letters, {d.theme.radius} px corners
            </li>
          </ul>
          <ol className="grid list-decimal gap-0.5 pl-5">
            {d.blocks.map((b) => (
              <li key={b.id}>
                {kit.blocks.find((x) => x.type === b.type)?.label ?? b.type}
                {blockHint(b) && <span className="text-muted">: {blockHint(b).slice(0, 50)}</span>}
              </li>
            ))}
          </ol>
        </div>
      </div>
      <Actions>
        <Button onClick={() => onUse("replace")}>Use it for this page</Button>
        <Button variant="quiet" onClick={() => onUse("append")}>
          Add the blocks below
        </Button>
        <Button variant="plain" onClick={() => onUse("theme")}>
          Colours only
        </Button>
      </Actions>
    </section>
  );
}
