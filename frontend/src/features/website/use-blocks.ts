"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { toastError } from "@/components/ui/toast";
import { newBlockId, type Block, type BlockDef } from "./types";

interface State {
  blocks: Block[];
  past: Block[][];
  future: Block[][];
  selected: string | null;
  /** The field typed in last, so one burst of typing is one step back. */
  typing: { field: string; at: number } | null;
}
type Change =
  | { do: "select"; id: string | null }
  | { do: "set"; blocks: Block[]; selected?: string | null }
  | { do: "prop"; id: string; key: string; value: unknown; at: number }
  | { do: "undo" }
  | { do: "redo" };

const STEPS = 60;
const BURST = 1200;

function reduce(s: State, c: Change): State {
  switch (c.do) {
    case "select":
      return c.id === s.selected ? s : { ...s, selected: c.id, typing: null };
    case "set":
      return { blocks: c.blocks, past: [...s.past, s.blocks].slice(-STEPS), future: [], selected: c.selected === undefined ? s.selected : c.selected, typing: null };
    case "prop": {
      const field = `${c.id}.${c.key}`;
      const same = s.typing?.field === field && c.at - s.typing.at < BURST;
      return {
        ...s,
        blocks: s.blocks.map((b) => (b.id === c.id ? { ...b, props: { ...b.props, [c.key]: c.value } } : b)),
        past: same ? s.past : [...s.past, s.blocks].slice(-STEPS),
        future: [],
        typing: { field, at: c.at },
      };
    }
    case "undo":
    case "redo": {
      const [from, to] = c.do === "undo" ? [s.past, s.future] : [s.future, s.past];
      const blocks = from.at(-1);
      if (!blocks) return s;
      const rest = from.slice(0, -1);
      const other = [...to, s.blocks];
      return { blocks, past: c.do === "undo" ? rest : other, future: c.do === "undo" ? other : rest, selected: blocks.some((b) => b.id === s.selected) ? s.selected : null, typing: null };
    }
  }
}

/** The blocks of one page, with undo. */
export function useBlocks(initial: Block[]) {
  const [s, change] = useReducer(reduce, { blocks: initial, past: [], future: [], selected: null, typing: null });
  const { blocks, selected } = s;
  return {
    blocks,
    selected: blocks.find((b) => b.id === selected) ?? null,
    canUndo: s.past.length > 0,
    canRedo: s.future.length > 0,
    undo: useCallback(() => change({ do: "undo" }), []),
    redo: useCallback(() => change({ do: "redo" }), []),
    select: useCallback((id: string | null) => change({ do: "select", id }), []),
    replace: (next: Block[]) => change({ do: "set", blocks: next, selected: null }),
    setProp: (id: string, key: string, value: unknown) => change({ do: "prop", id, key, value, at: Date.now() }),
    /** Without a place, the new block goes where it belongs: bars on top, others under the selected block or above the footer. */
    insert(def: BlockDef, at?: number) {
      const block = { id: newBlockId(), type: def.type, props: { ...def.defaults } };
      let i = at;
      if (i === undefined) {
        const selectedAt = blocks.findIndex((b) => b.id === selected);
        const footerAt = blocks.findIndex((b) => b.type === "footer");
        if (def.type === "announcement") i = 0;
        else if (def.type === "header") i = blocks.findIndex((b) => b.type === "announcement") + 1;
        else if (selectedAt >= 0) i = selectedAt + 1;
        else i = footerAt >= 0 && def.type !== "footer" ? footerAt : blocks.length;
      }
      change({ do: "set", blocks: blocks.toSpliced(i, 0, block), selected: block.id });
    },
    /** `to` counts places between blocks: 0 is the very top. */
    move(from: number, to: number) {
      const target = from < to ? to - 1 : to;
      if (target === from || target < 0 || target >= blocks.length) return;
      change({ do: "set", blocks: blocks.toSpliced(from, 1).toSpliced(target, 0, blocks[from]) });
    },
    duplicate(id: string) {
      const i = blocks.findIndex((b) => b.id === id);
      const copy = { ...structuredClone(blocks[i]), id: newBlockId() };
      change({ do: "set", blocks: blocks.toSpliced(i + 1, 0, copy), selected: copy.id });
    },
    remove: (id: string) => change({ do: "set", blocks: blocks.filter((b) => b.id !== id), selected: null }),
  };
}

/** Saves a value a moment after it stops changing, one save at a time, and once more when the screen closes. */
export function useAutosave<T>(value: T, save: (value: T) => Promise<unknown>, ms: number) {
  const [saved, setSaved] = useState(value);
  const [failed, setFailed] = useState(false);
  const latest = useRef({ value, save });
  const sent = useRef<T | null>(value);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    latest.current = { value, save };
  });
  const flush = useCallback(() => {
    const now = latest.current;
    if (sent.current === now.value) return queue.current;
    sent.current = now.value;
    queue.current = queue.current
      .then(() => now.save(now.value))
      .then(() => {
        setSaved(now.value);
        setFailed(false);
      })
      .catch((err: unknown) => {
        // Try again with the next change.
        if (sent.current === now.value) sent.current = null;
        setFailed(true);
        toastError(err);
      });
    return queue.current;
  }, []);
  useEffect(() => {
    if (sent.current === value) return;
    const timer = setTimeout(() => void flush(), ms);
    return () => clearTimeout(timer);
  }, [value, ms, flush]);
  useEffect(() => () => void flush(), [flush]);
  const status = failed ? "failed" : saved === value ? "saved" : "saving";
  useEffect(() => {
    if (status === "saved") return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [status]);
  return { status, flush } as const;
}
