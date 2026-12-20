"use client";

import { useSyncExternalStore } from "react";
import { Button } from "./button";

interface Toast {
  id: number;
  text: string;
  undo?: () => void;
}

let toasts: Toast[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const set = (next: Toast[]) => {
  toasts = next;
  listeners.forEach((l) => l());
};
const drop = (id: number) => set(toasts.filter((t) => t.id !== id));

/** A short message in the corner. Pass `undo` to offer taking the action back. */
export function toast(text: string, undo?: () => void) {
  const id = nextId++;
  // The same message twice in a row (a double click, two realtime events) shows once.
  set([...toasts.filter((t) => t.text !== text), { id, text, undo }].slice(-4));
  setTimeout(() => drop(id), undo ? 7000 : 4000);
}

/** Say what went wrong, in the words the API used. */
export function toastError(err: unknown) {
  toast(err instanceof Error && err.message ? err.message : "Something went wrong. Try again.");
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const none: Toast[] = [];

export function Toaster() {
  const list = useSyncExternalStore(subscribe, () => toasts, () => none);
  return (
    <div role="status" aria-live="polite" popover="manual" ref={keepOnTop} data-count={list.length} className="inset-auto right-4 bottom-4 m-0 grid justify-items-end gap-2 border-0 bg-transparent p-0 max-lg:left-4 max-lg:bottom-24 lg:right-6 lg:bottom-6">
      {list.map((t) => (
        <div key={t.id} className="flex min-h-11 animate-arrive items-center gap-3 rounded-card bg-board py-2 pr-2 pl-4 text-sm text-board-type shadow-lift">
          <span className="max-w-[60ch] pr-2">{t.text}</span>
          {t.undo && (
            <Button
              variant="board"
              size="sm"
              onClick={() => {
                t.undo?.();
                drop(t.id);
              }}
            >
              Undo
            </Button>
          )}
        </div>
      ))}
    </div>
  );
}

/** Toasts live in the browser's top layer, re-opened for every new one, so a dialog never covers them. */
function keepOnTop(el: HTMLDivElement | null) {
  if (!el) return;
  const raise = () => {
    if (el.matches(":popover-open")) el.hidePopover();
    if (el.childElementCount) el.showPopover();
  };
  raise();
  const seen = new MutationObserver(raise);
  seen.observe(el, { childList: true });
  return () => seen.disconnect();
}
