"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Form, Input } from "@/components/ui/form";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useAction } from "@/lib/query";
import type { Tone } from "./ai-voice";

interface Answer {
  reply: string;
  language: string;
  handoff: boolean;
  handoffReason: string | null;
  sources: string[];
  latencyMs: number;
}
interface Turn {
  question: string;
  answer?: Answer;
}

/** Ask what a customer would ask. Answered with the live settings; nothing is sent to anyone. */
export function Playground({ tone, example, demo }: { tone: Tone; example: { question: string; answer: string } | null; /** No AI key on the server: answers come from simple rules. */ demo: boolean }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const ask = useAction(
    (question: string) =>
      api.post<Answer>("/ai/playground", {
        question,
        tone,
        history: turns.flatMap((t) => (t.answer ? [{ from: "customer", text: t.question }, { from: "ai", text: t.answer.reply }] : [])).slice(-20),
      }),
    { refresh: ["workspace"], onError: () => setTurns((all) => all.slice(0, -1)) },
  );
  return (
    <section className="grid gap-3">
      <div>
        <h2 className="text-lg">Try it before customers do</h2>
        <p className="text-sm text-muted">Ask what a customer would ask. Nothing here is sent to anyone.{demo && " The server has no AI key yet, so these answers come from simple built-in rules."}</p>
      </div>
      <div className="grid gap-4 rounded-card surface-desk p-4 shadow-edge">
        <div className="grid max-h-112 content-start gap-3 overflow-y-auto" aria-live="polite">
          {example && (
            <>
              <Bubble from="customer">{example.question}</Bubble>
              <Bubble from="ai" note={`Example, ${tone.toLowerCase()} tone`}>
                {example.answer}
              </Bubble>
            </>
          )}
          {turns.map((t, i) => (
            <div key={i} className="grid gap-3">
              <Bubble from="customer">{t.question}</Bubble>
              {t.answer ? (
                <Bubble from="ai" lang={t.answer.language} note={t.answer.handoff ? `Would hand over to your team${t.answer.handoffReason ? `: ${t.answer.handoffReason}` : ""}` : `Answered in ${(t.answer.latencyMs / 1000).toFixed(1)} s${t.answer.sources.length ? `, from ${t.answer.sources.join(", ")}` : ""}`}>
                  {t.answer.reply}
                </Bubble>
              ) : (
                <p className="animate-blink justify-self-end text-xs text-muted">The AI is writing</p>
              )}
            </div>
          ))}
        </div>
        <Form
          className="grid-cols-[minmax(0,1fr)_auto] gap-2"
          onSubmit={async (v, form) => {
            if (!v.question || ask.busy) return;
            form.reset();
            setTurns((all) => [...all, { question: v.question }]);
            const answer = await ask.run(v.question);
            if (answer) setTurns((all) => all.map((t, i) => (i === all.length - 1 ? { ...t, answer } : t)));
          }}
        >
          <Input name="question" autoComplete="off" aria-label="Ask the AI a test question" placeholder="Try: delivery koto din lagbe?" />
          <Button type="submit" variant="quiet" busy={ask.busy}>
            Ask
          </Button>
        </Form>
      </div>
    </section>
  );
}

function Bubble({ from, note, lang = "bn", children }: { from: "customer" | "ai"; note?: string; lang?: string; children: ReactNode }) {
  const out = from === "ai";
  return (
    <div className={cn("grid max-w-[85%] gap-1", out ? "justify-self-end" : "justify-self-start")}>
      <p lang={lang} className={cn("rounded-bubble px-3.5 py-2 text-sm whitespace-pre-wrap shadow-edge wrap-anywhere", out ? "rounded-br-[4px] bg-board text-board-type" : "rounded-bl-[4px] surface-cotton")}>
        {children}
      </p>
      {note && <span className="justify-self-end text-xs text-muted">{note}</span>}
    </div>
  );
}
