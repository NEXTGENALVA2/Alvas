"use client";

import { useState, type DragEvent } from "react";
import { Button, IconButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Overline } from "@/components/ui/page";
import { cn } from "@/lib/cn";
import { blockHint, type Block, type BuilderKit } from "./types";

/** What is being dragged: a new block from the library, or one already on the page. */
export type Drag = { type: string } | { from: number } | null;

export function BlockLibrary({ kit, setDrag, onAdd, below }: { kit: BuilderKit; setDrag: (d: Drag) => void; onAdd: (type: string) => void; below: boolean }) {
  return (
    <>
      <p className="text-sm text-muted">Click a block to add it {below ? "under the selected one" : "to the page"}, or drag it onto the preview.</p>
      {[...new Set(kit.blocks.map((d) => d.group))].map((group) => (
        <section key={group} className="grid gap-2">
          <Overline as="h2">{group}</Overline>
          <ul className="grid gap-2">
            {kit.blocks
              .filter((d) => d.group === group)
              .map((d) => (
                <li key={d.type}>
                  <button
                    type="button"
                    draggable
                    className="grid w-full cursor-grab gap-0.5 rounded-input bg-cotton px-3 py-2 text-left shadow-edge transition-shadow hover:shadow-lift active:cursor-grabbing"
                    onClick={() => onAdd(d.type)}
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/plain", d.type);
                      e.dataTransfer.effectAllowed = "copy";
                      setDrag({ type: d.type });
                    }}
                    onDragEnd={() => setDrag(null)}
                  >
                    <span className="text-sm font-medium">{d.label}</span>
                    <span className="text-xs text-muted">{d.description}</span>
                  </button>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </>
  );
}

/** The blocks of the page from top to bottom: open, drag or move them. */
export function PageBlocks({ blocks, kit, drag, setDrag, onOpen, onMove, onDrop, onAdd }: { blocks: Block[]; kit: BuilderKit; drag: Drag; setDrag: (d: Drag) => void; onOpen: (id: string) => void; onMove: (from: number, to: number) => void; onDrop: (type: string, at: number) => void; onAdd: () => void }) {
  /** The gap a dragged block would land in. */
  const [gap, setGap] = useState<number | null>(null);
  const gapAt = (e: DragEvent<HTMLLIElement>, i: number) => {
    const r = e.currentTarget.getBoundingClientRect();
    return e.clientY > r.top + r.height / 2 ? i + 1 : i;
  };
  const drop = (at: number) => {
    if (drag) {
      if ("type" in drag) onDrop(drag.type, at);
      else onMove(drag.from, at);
    }
    setGap(null);
    setDrag(null);
  };
  return (
    <section className="grid gap-3">
      <p className="text-sm text-muted">{blocks.length ? "Click a block here or in the preview to change it. Drag to reorder." : "This page is empty."}</p>
      <ol className="grid" onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setGap(null)}>
        {blocks.map((b, i) => {
          const label = kit.blocks.find((d) => d.type === b.type)?.label ?? b.type;
          return (
            <li
              key={b.id}
              draggable
              className={cn(
                "group relative flex items-center gap-1 border-b border-rule py-0.5 transition-colors hover:bg-paper-2",
                drag && "from" in drag && drag.from === i && "opacity-45",
                "before:absolute before:inset-x-0 before:-top-px before:hidden before:h-0.5 before:bg-ink after:absolute after:inset-x-0 after:-bottom-px after:hidden after:h-0.5 after:bg-ink",
                gap === i && "before:block",
                gap === blocks.length && i === blocks.length - 1 && "after:block",
              )}
              onDragStart={(e) => {
                e.dataTransfer.setData("text/plain", b.id);
                e.dataTransfer.effectAllowed = "move";
                setDrag({ from: i });
              }}
              onDragEnd={() => {
                setGap(null);
                setDrag(null);
              }}
              onDragOver={(e) => {
                if (!drag) return;
                e.preventDefault();
                setGap(gapAt(e, i));
              }}
              onDrop={(e) => {
                e.preventDefault();
                drop(gapAt(e, i));
              }}
            >
              <Icon name="i-drag" size={14} className="cursor-grab text-muted" />
              <button type="button" className="grid min-h-11 min-w-0 flex-1 content-center px-1 text-left" onClick={() => onOpen(b.id)}>
                <span className="text-sm font-medium">{label}</span>
                {blockHint(b) && <span className="truncate text-xs text-muted">{blockHint(b)}</span>}
              </button>
              <IconButton icon="i-up" size={14} className="size-9 lg:size-7" label={`Move ${label} up`} disabled={i === 0} onClick={() => onMove(i, i - 1)} />
              <IconButton icon="i-down" size={14} className="size-9 lg:size-7" label={`Move ${label} down`} disabled={i === blocks.length - 1} onClick={() => onMove(i, i + 2)} />
            </li>
          );
        })}
      </ol>
      <Button size="sm" variant="quiet" icon="i-plus" className="justify-self-start" onClick={onAdd}>
        Add a block
      </Button>
    </section>
  );
}
