"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { Button, ButtonLink, IconButton } from "@/components/ui/button";
import { ChipButton } from "@/components/ui/chip";
import { confirmAction } from "@/components/ui/confirm";
import { Check, FieldRow, Form, Input, Segmented, Select, Textarea, TextField } from "@/components/ui/form";
import { Icon } from "@/components/ui/icon";
import { Actions } from "@/components/ui/modal";
import { Overline } from "@/components/ui/page";
import { toast } from "@/components/ui/toast";
import { usePlatforms } from "@/features/channels/platforms";
import { statusLabel } from "@/features/orders/status";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago } from "@/lib/format";
import { useAction } from "@/lib/query";
import { useSession } from "@/lib/session";
import { ACTIONS, actionsFor, bodyOf, emptyRule, hasKeywords, TRIGGER_KEYS, TRIGGERS, variablesFor, withTrigger, type ActionType, type AutomationMeta, type Rule, type RuleAction, type RuleDraft, type RuleRun, type Trigger } from "./rules";

const WEEK = [
  [6, "Sat"],
  [0, "Sun"],
  [1, "Mon"],
  [2, "Tue"],
  [3, "Wed"],
  [4, "Thu"],
  [5, "Fri"],
] as const;
const MATCH = [
  ["any", "Any word"],
  ["all", "All words"],
  ["exact", "Exactly"],
] as const;
const MAX_ACTIONS = 6;
const flip = <T,>(list: T[], item: T, on: boolean) => (on ? [...list, item] : list.filter((x) => x !== item));

/** When, if and then. Render it with a key per rule, so it starts from that rule. */
export function RuleEditor({ rule, trigger, meta, runs, editable }: { rule?: Rule; trigger: Trigger; meta: AutomationMeta; runs: RuleRun[]; editable: boolean }) {
  const router = useRouter();
  const { flag } = useSession();
  const [r, setRule] = useState<RuleDraft>(() => rule ?? emptyRule(trigger));
  const [words, setWords] = useState(r.keywords.join(", "));
  const set = (changes: Partial<RuleDraft>) => setRule((old) => ({ ...old, ...changes }));
  const save = useAction((body: ReturnType<typeof bodyOf>) => (rule ? api.patch<Rule>(`/automation/rules/${rule.id}`, body) : api.post<Rule>("/automation/rules", body)), { refresh: ["automation"], done: rule ? "Rule saved." : "Rule created and on." });
  const remove = useAction(() => api.del(`/automation/rules/${rule?.id}`), { refresh: ["automation"], done: "Rule deleted." });
  const submit = async () => {
    const empty = r.actions.find((a) => (ACTIONS[a.type].field === "text" && !a.text?.trim()) || (ACTIONS[a.type].field === "tag" && !a.tag?.trim()));
    if (empty) return toast(`"${ACTIONS[empty.type].label}" still needs its ${ACTIONS[empty.type].field === "tag" ? "tag" : "words"}.`);
    if (r.trigger === "order_status" && !r.config.statuses?.length) return toast("Pick at least one order status.");
    const saved = await save.run(bodyOf(r));
    if (saved && !rule) router.replace(`/automation/${saved.id}`, { scroll: false });
  };
  const keywords = hasKeywords(r.trigger);
  const ran = runs.filter((x) => x.ruleId === rule?.id).slice(0, 6);
  return (
    <div className="grid gap-4">
      <header className="flex items-start justify-between gap-3">
        <h2 className="min-w-0 text-lg wrap-anywhere">{r.name || "New rule"}</h2>
        <ButtonLink size="sm" variant="plain" href="/automation" scroll={false} className="max-lg:hidden">
          Close
        </ButtonLink>
      </header>
      <Form onSubmit={() => void submit()}>
        <fieldset disabled={!editable} className="grid min-w-0 gap-6">
          <TextField label="Name" required maxLength={80} value={r.name} onChange={(e) => set({ name: e.target.value })} placeholder="Price question" />
          <Step n={1} title="When">
            <div className="grid gap-1.5" role="radiogroup" aria-label="When">
              {TRIGGER_KEYS.map((k) => (
                <label key={k} className={cn("flex cursor-pointer items-start gap-2.5 rounded-input border border-rule-2 bg-cotton px-3 py-2 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus", r.trigger === k && "border-ink shadow-[inset_0_0_0_1px_var(--color-ink)]")}>
                  <input type="radio" name="trigger" className="sr-only" checked={r.trigger === k} onChange={() => setRule(withTrigger(r, k))} />
                  <Icon name={TRIGGERS[k].icon} size={16} className="mt-0.5 text-ink-2" />
                  <span className="grid gap-0.5 text-sm">
                    <span className="font-medium">{TRIGGERS[k].label}</span>
                    <span className="text-xs text-muted">{TRIGGERS[k].help}</span>
                  </span>
                </label>
              ))}
            </div>
            {r.trigger === "order_status" && (
              <Choices label="The order becomes" options={meta.statuses.map((s) => [s, statusLabel(s)] as const)} picked={r.config.statuses ?? []} onChange={(statuses) => set({ config: { ...r.config, statuses } })} />
            )}
            {r.trigger === "outside_hours" && (
              <>
                <Choices label="The shop is open on" options={WEEK} picked={r.config.days ?? []} onChange={(days) => set({ config: { ...r.config, days } })} />
                <FieldRow cols={3}>
                  <TextField label="Opens" type="time" required value={r.config.from ?? "10:00"} onChange={(e) => set({ config: { ...r.config, from: e.target.value } })} />
                  <TextField label="Closes" type="time" required value={r.config.to ?? "22:00"} onChange={(e) => set({ config: { ...r.config, to: e.target.value } })} />
                  <TextField label="Repeat after (hours)" type="number" min={1} max={72} required value={r.config.cooldownHours ?? 12} onChange={(e) => set({ config: { ...r.config, cooldownHours: Number(e.target.value) } })} />
                </FieldRow>
              </>
            )}
            {r.trigger !== "order_status" && <ChannelChoices trigger={r.trigger} picked={r.channels} onChange={(channels) => set({ channels })} />}
          </Step>
          {keywords && (
            <Step n={2} title="If it says">
              <TextField
                label="Words or phrases"
                value={words}
                onChange={(e) => {
                  setWords(e.target.value);
                  set({ keywords: [...new Set(e.target.value.split(/[,،\n]/).map((w) => w.trim()).filter(Boolean))] });
                }}
                placeholder="price, dam, koto, দাম"
                help={`Put commas between them. Bangla, Banglish and English all work. Leave it empty for every ${r.trigger}.`}
              />
              <Segmented label="How the words match" small options={MATCH} value={r.match} onChange={(match) => set({ match })} disabled={!editable} className="justify-self-start" />
            </Step>
          )}
          <Step n={keywords ? 3 : 2} title="Then">
            <ActionList draft={r} meta={meta} onChange={(actions) => set({ actions })} />
            {r.trigger !== "order_status" && (
              <Check checked={r.stopAi} onChange={(e) => set({ stopAi: e.target.checked })}>
                The AI does not also answer when this runs
              </Check>
            )}
          </Step>
        </fieldset>
        {editable && (
          <Actions>
            <Button type="submit" busy={save.busy}>
              {rule ? "Save rule" : "Create rule"}
            </Button>
            {rule && (
              <ButtonLink variant="plain" href={`/automation?try=${rule.id}`} scroll={false}>
                Test it
              </ButtonLink>
            )}
            {rule && flag("delete") && (
              <Button variant="plain" icon="i-trash" className="text-error" onClick={async () => (await confirmAction(`Delete the rule "${rule.name}"?`, { action: "Delete", danger: true })) && (await remove.run()) !== undefined && router.push("/automation", { scroll: false })}>
                Delete
              </Button>
            )}
          </Actions>
        )}
      </Form>
      {rule && (
        <section className="grid gap-1">
          <Overline>This rule ran</Overline>
          {ran.length ? (
            <ul>
              {ran.map((x) => (
                <li key={x.id} className="flex items-center justify-between gap-3 border-b border-rule py-2 text-sm">
                  <span className={cn("min-w-0 truncate", !x.ok && "text-error")}>{x.subject}</span>
                  <span className="shrink-0 text-xs text-muted">{ago(x.at)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">Not lately.</p>
          )}
        </section>
      )}
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-2">
      <span aria-hidden="true" className="grid size-6 place-items-center rounded-full bg-board font-mono text-xs text-board-type">
        {n}
      </span>
      <div className="grid gap-3">
        <h3 className="text-base leading-6">{title}</h3>
        {children}
      </div>
    </section>
  );
}

function Choices<T extends string | number>({ label, options, picked, onChange, help }: { label: string; options: readonly (readonly [T, string])[]; picked: T[]; onChange: (picked: T[]) => void; help?: string }) {
  return (
    <div role="group" aria-label={label} className="grid gap-1.5">
      <span className="text-sm font-medium text-ink-2">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {options.map(([key, text]) => (
          <Check key={key} checked={picked.includes(key)} onChange={(e) => onChange(flip(picked, key, e.target.checked))}>
            {text}
          </Check>
        ))}
      </div>
      {help && <span className="text-xs text-muted">{help}</span>}
    </div>
  );
}

function ChannelChoices({ trigger, picked, onChange }: { trigger: Trigger; picked: string[]; onChange: (picked: string[]) => void }) {
  const { platforms } = usePlatforms();
  const options = platforms.filter((p) => (trigger === "comment" ? p.comments : p.chat)).map((p) => [p.type, p.type === "MESSENGER" && trigger !== "comment" ? "Messenger" : p.label] as const);
  return <Choices label="On" options={options} picked={picked} onChange={onChange} help="Pick none for everywhere." />;
}

function ActionList({ draft: r, meta, onChange }: { draft: RuleDraft; meta: AutomationMeta; onChange: (actions: RuleAction[]) => void }) {
  const list = useRef<HTMLOListElement>(null);
  const lastField = useRef<number | null>(null);
  const allowed = actionsFor(r.trigger);
  const change = (i: number, changes: Partial<RuleAction>) => onChange(r.actions.map((a, j) => (j === i ? { ...a, ...changes } : a)));
  const fields = r.actions.flatMap((a, i) => (ACTIONS[a.type].field === "text" ? [i] : []));
  /** Put {name} where the cursor last was. */
  const insert = (key: string) => {
    const i = lastField.current !== null && fields.includes(lastField.current) ? lastField.current : fields[0];
    const box = list.current?.querySelector<HTMLTextAreaElement>(`textarea[data-action="${i}"]`);
    if (!box) return;
    box.setRangeText(`{${key}}`, box.selectionStart, box.selectionEnd, "end");
    box.focus();
    change(i, { text: box.value });
  };
  const next = allowed.find((a) => !r.actions.some((x) => x.type === a)) ?? "notify";
  return (
    <>
      <ol ref={list} className="grid gap-3">
        {r.actions.map((a, i) => {
          const field = ACTIONS[a.type].field;
          return (
            <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1.5">
              <Select aria-label={`Action ${i + 1}`} value={a.type} onChange={(e) => change(i, { type: e.target.value as ActionType })} options={allowed.map((k) => [k, ACTIONS[k].label] as const)} />
              {r.actions.length > 1 ? <IconButton icon="i-trash" size={16} label={`Remove action ${i + 1}`} onClick={() => onChange(r.actions.filter((_, j) => j !== i))} /> : <span />}
              {(field === "text" || field === "note") && (
                <Textarea
                  data-action={i}
                  aria-label={field === "note" ? "Note for the team" : "Words to send"}
                  rows={field === "note" ? 1 : 3}
                  maxLength={1000}
                  value={a.text ?? ""}
                  onFocus={() => {
                    lastField.current = i;
                  }}
                  onChange={(e) => change(i, { text: e.target.value })}
                  placeholder={field === "note" ? "Note for the team (optional)" : "Hi {first_name}! …"}
                />
              )}
              {field === "tag" && <Input aria-label="Tag" maxLength={40} value={a.tag ?? ""} onChange={(e) => change(i, { tag: e.target.value })} placeholder="complaint" />}
            </li>
          );
        })}
      </ol>
      {fields.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
          Add:
          {variablesFor(meta, r.trigger).map((v) => (
            <ChipButton key={v.key} title={v.label} onClick={() => insert(v.key)}>
              {v.label}
            </ChipButton>
          ))}
        </div>
      )}
      {r.actions.length < MAX_ACTIONS && (
        <Button size="sm" variant="plain" icon="i-plus" className="justify-self-start" onClick={() => onChange([...r.actions, { type: next }])}>
          Add an action
        </Button>
      )}
    </>
  );
}
