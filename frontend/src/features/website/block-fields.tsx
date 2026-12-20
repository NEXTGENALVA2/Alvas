"use client";

import { Button } from "@/components/ui/button";
import { Check, Field, Input, SelectField, TextareaField, TextField } from "@/components/ui/form";
import { Icon } from "@/components/ui/icon";
import { titleCase } from "@/lib/format";
import type { Block, BlockField, BuilderKit } from "./types";

/** Everything that can be changed on one block. */
export function BlockFields({ block: b, kit, onChange, onBack, onDuplicate, onRemove }: { block: Block; kit: BuilderKit; onChange: (id: string, key: string, value: unknown) => void; onBack: () => void; onDuplicate: (id: string) => void; onRemove: (id: string) => void }) {
  const def = kit.blocks.find((d) => d.type === b.type);
  const field = (f: BlockField) => <FieldInput key={f.key} field={f} value={b.props[f.key]} onChange={(v) => onChange(b.id, f.key, v)} />;
  return (
    <section className="grid gap-4">
      <button type="button" className="inline-flex min-h-9 items-center gap-1.5 justify-self-start text-sm font-medium text-ink-2 hover:text-ink" onClick={onBack}>
        <Icon name="i-back" size={14} />
        All blocks on this page
      </button>
      <div className="grid gap-1">
        <h2 className="text-lg">{def?.label ?? b.type}</h2>
        {def && <p className="text-sm text-muted">{def.description}</p>}
      </div>
      {def?.fields.map(field)}
      <details className="rounded-card border border-rule-2 px-3">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium">Background, spacing and screens</summary>
        <div className="grid gap-3 pb-3">{kit.styleFields.map(field)}</div>
      </details>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="quiet" icon="i-copy" onClick={() => onDuplicate(b.id)}>
          Duplicate
        </Button>
        <Button size="sm" variant="plain" icon="i-trash" className="text-error" onClick={() => onRemove(b.id)}>
          Remove
        </Button>
      </div>
    </section>
  );
}

function FieldInput({ field: f, value, onChange }: { field: BlockField; value: unknown; onChange: (value: unknown) => void }) {
  const text = value === null || value === undefined ? "" : String(value);
  const common = { label: f.label, help: f.help };
  switch (f.type) {
    case "toggle":
      return (
        <Check checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)}>
          {f.label}
        </Check>
      );
    case "select":
      return <SelectField {...common} value={text || f.options?.[0]} onChange={(e) => onChange(e.target.value)} options={(f.options ?? []).map((o) => [o, titleCase(o)] as const)} />;
    case "textarea":
      return <TextareaField {...common} rows={3} value={text} onChange={(e) => onChange(e.target.value)} />;
    case "lines":
      return <TextareaField {...common} help={f.help ?? "One per line. Put a | between the parts of a line."} rows={5} value={text} onChange={(e) => onChange(e.target.value)} />;
    case "number":
      return <TextField {...common} type="number" min={1} max={60} value={text} onChange={(e) => onChange(Number(e.target.value))} />;
    case "color":
      return <ColorField label={f.label} value={text || "#000000"} onChange={onChange} />;
    case "image":
      return (
        <Field label={f.label} help={f.help ?? "A link to a picture that anyone can open."}>
          {(p) => (
            <>
              <Input {...p} inputMode="url" value={text} placeholder="https://…" onChange={(e) => onChange(e.target.value)} />
              {text && <img src={text} alt="" className="mt-1 max-h-32 justify-self-start rounded-input bg-paper-3 object-cover" />}
            </>
          )}
        </Field>
      );
    default:
      return <TextField {...common} value={text} placeholder={f.type === "link" ? "/page, #section or https://…" : undefined} onChange={(e) => onChange(e.target.value)} />;
  }
}

export function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <Field label={label}>
      {(p) => (
        <span className="flex items-center gap-2">
          <input {...p} type="color" value={value.slice(0, 7)} onChange={(e) => onChange(e.target.value)} className="h-11 w-14 cursor-pointer rounded-input border border-rule-2 bg-cotton p-1 lg:h-9.5" />
          <span className="fig text-xs text-muted">{value}</span>
        </span>
      )}
    </Field>
  );
}
