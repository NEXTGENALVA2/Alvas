"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Button } from "./button";
import { Field, Input } from "./form";
import { Actions, Modal } from "./modal";

interface Ask {
  id: number;
  title: string;
  body?: ReactNode;
  action: string;
  danger?: boolean;
  /** Ask for a line of text instead of only yes or no. */
  input?: { label: string; initial?: string; placeholder?: string; required?: boolean; type?: string };
  resolve: (answer: string | null) => void;
}

let current: Ask | null = null;
let nextId = 1;
const listeners = new Set<() => void>();
const set = (ask: Ask | null) => {
  current = ask;
  listeners.forEach((l) => l());
};
const ask = (a: Omit<Ask, "id" | "resolve">) =>
  new Promise<string | null>((resolve) => {
    current?.resolve(null);
    set({ ...a, id: nextId++, resolve });
  });

/** "Are you sure?" Resolves true when the person agrees. */
export const confirmAction = async (title: string, opts: { body?: ReactNode; action?: string; danger?: boolean } = {}) => (await ask({ title, action: "Continue", ...opts })) !== null;

/** Ask for one line of text. Resolves null when the person backs out. */
export const askText = (title: string, label: string, opts: { initial?: string; placeholder?: string; action?: string; body?: ReactNode; required?: boolean; type?: string } = {}) =>
  ask({ title, body: opts.body, action: opts.action ?? "Save", input: { label, initial: opts.initial, placeholder: opts.placeholder, required: opts.required ?? true, type: opts.type } });

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Draws the question asked by confirmAction or askText. Mounted once in the app shell. */
export function ConfirmHost() {
  const a = useSyncExternalStore(subscribe, () => current, () => null);
  return a ? <AskDialog key={a.id} ask={a} /> : null;
}

function AskDialog({ ask: a }: { ask: Ask }) {
  const [text, setText] = useState(a.input?.initial ?? "");
  const done = (answer: string | null) => {
    set(null);
    a.resolve(answer);
  };
  return (
    <Modal title={a.title} size="sm" onClose={() => done(null)}>
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          done(text.trim());
        }}
      >
        {a.body && <div className="text-sm text-ink-2">{a.body}</div>}
        {a.input && <Field label={a.input.label}>{(p) => <Input {...p} autoFocus type={a.input?.type} required={a.input?.required} placeholder={a.input?.placeholder} value={text} onChange={(e) => setText(e.target.value)} />}</Field>}
        <Actions>
          <Button type="submit" variant={a.danger ? "danger" : "ink"} autoFocus={!a.input}>
            {a.action}
          </Button>
          <Button variant="plain" onClick={() => done(null)}>
            Cancel
          </Button>
        </Actions>
      </form>
    </Modal>
  );
}
