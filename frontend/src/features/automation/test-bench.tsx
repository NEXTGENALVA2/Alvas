"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Check, FieldRow, Form, SelectField, TextField } from "@/components/ui/form";
import { statusLabel } from "@/features/orders/status";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago } from "@/lib/format";
import { useAction } from "@/lib/query";
import { ACTIONS, hasKeywords, TRIGGER_KEYS, TRIGGERS, type AutomationMeta, type Rule, type RuleAction, type RuleRun, type Trigger } from "./rules";

interface Answer {
  fired: { ruleId: string; name: string; why: string; actions: RuleAction[] }[];
  aiAnswers: boolean;
}
const tonight = () => {
  const at = new Date();
  at.setDate(at.getDate() + 1);
  at.setHours(2, 0, 0, 0);
  return at.toISOString();
};

/** Try the rules without sending anything, and see what they did lately. */
export function TestBench({ meta, runs, rule }: { meta: AutomationMeta; runs: RuleRun[]; rule?: Rule }) {
  // "Test it" on a rule fills in something that should set it off.
  const [trigger, setTrigger] = useState<Trigger>(rule?.trigger === "new_conversation" || rule?.trigger === "outside_hours" ? "message" : (rule?.trigger ?? "message"));
  const [answer, setAnswer] = useState<Answer | null>(null);
  const test = useAction((v: Record<string, string>) =>
    api.post<Answer>("/automation/test", {
      trigger,
      text: v.text,
      status: trigger === "order_status" ? v.status : undefined,
      isNew: v.isNew === "on",
      at: v.time === "night" ? tonight() : undefined,
    }),
  );
  return (
    <div className="grid gap-8">
      <section className="grid gap-3">
        <h2 className="text-lg">Try your rules</h2>
        <p className="text-sm text-muted">Type what a customer might write and see which rules would answer. Nothing is sent.</p>
        <Form onSubmit={async (v) => setAnswer((await test.run(v)) ?? null)} onChange={() => setAnswer(null)}>
          <FieldRow className="grid-cols-2">
            <SelectField label="When" value={trigger} onChange={(e) => setTrigger(e.target.value as Trigger)} options={TRIGGER_KEYS.map((k) => [k, TRIGGERS[k].short] as const)} />
            {trigger === "order_status" ? (
              <SelectField label="Becomes" name="status" defaultValue={rule?.config.statuses?.[0] ?? "PICKUP_BOOKED"} options={meta.statuses.map((s) => [s, statusLabel(s)] as const)} />
            ) : (
              <SelectField label="At" name="time" defaultValue={rule?.trigger === "outside_hours" ? "night" : "now"} options={[["now", "Now"], ["night", "2 am tonight"]]} />
            )}
          </FieldRow>
          {trigger !== "order_status" && <TextField label={trigger === "comment" ? "Comment" : "Message"} name="text" required maxLength={500} defaultValue={rule?.keywords[0] ?? "dam koto?"} />}
          {trigger === "message" && (
            <Check name="isNew" defaultChecked={rule?.trigger === "new_conversation"}>
              First message from this customer
            </Check>
          )}
          <Button type="submit" variant="quiet" busy={test.busy} className="justify-self-start">
            Test
          </Button>
        </Form>
        <div aria-live="polite">{answer && <Outcome answer={answer} trigger={trigger} />}</div>
      </section>
      <section className="grid gap-2">
        <h2 className="text-lg">Activity</h2>
        {runs.length ? (
          <ul>
            {runs.slice(0, 25).map((x) => (
              <li key={x.id} className="grid grid-cols-[0.5rem_minmax(0,1fr)] gap-2.5 border-b border-rule py-2 text-sm">
                <i className={cn("mt-1.5 size-2 rounded-full", x.ok ? "bg-success" : "bg-error")} />
                <div className="min-w-0">
                  <p className="flex items-baseline justify-between gap-3">
                    <Link href={`/automation/${x.ruleId}`} scroll={false} className="truncate font-medium">
                      {x.ruleName}
                    </Link>
                    <span className="shrink-0 text-xs text-muted">{ago(x.at)}</span>
                  </p>
                  <p className="text-ink-2 wrap-anywhere">{x.subject}</p>
                  {x.detail && <p className={cn("text-xs wrap-anywhere", x.ok ? "text-muted" : "text-error")}>{x.detail}</p>}
                  {x.conversationId && (
                    <Link href={`/messages/${x.conversationId}`} className="text-xs">
                      Open the chat
                    </Link>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">When a rule runs, it shows up here right away.</p>
        )}
      </section>
    </div>
  );
}

function Outcome({ answer, trigger }: { answer: Answer; trigger: Trigger }) {
  if (!answer.fired.length) return <p className="rounded-card bg-cotton p-3 text-sm shadow-edge">No rule runs.{hasKeywords(trigger) && " The AI answers this one."}</p>;
  return (
    <div className="grid gap-2">
      <ol className="grid gap-2">
        {answer.fired.map((f) => (
          <li key={f.ruleId} className="grid gap-1 rounded-card bg-cotton p-3 text-sm shadow-edge">
            <Link href={`/automation/${f.ruleId}`} scroll={false} className="justify-self-start font-medium">
              {f.name}
            </Link>
            <span className="text-xs text-muted">{f.why}</span>
            <ul className="mt-1 grid gap-1.5">
              {f.actions.map((a, i) => (
                <li key={i}>
                  {ACTIONS[a.type]?.label ?? a.type}
                  {a.tag && `: ${a.tag}`}
                  {a.text && <q className="mt-0.5 block rounded-input bg-paper-2 px-2 py-1.5 text-ink-2 [quotes:none]">{a.text}</q>}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
      {trigger === "message" && <p className="text-sm text-muted">{answer.aiAnswers ? "The AI answers too." : "The AI stays quiet."}</p>}
    </div>
  );
}
