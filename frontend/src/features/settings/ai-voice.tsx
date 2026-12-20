"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Check, Segmented, Switch, TextareaField, TextField } from "@/components/ui/form";
import { toast } from "@/components/ui/toast";
import { useProducts } from "@/features/inventory/stock";
import { api } from "@/lib/api";
import { useAction, useApi } from "@/lib/query";
import type { Product } from "@/lib/types";
import { Knowledge } from "./knowledge";
import { Playground } from "./playground";

export type Tone = "FRIENDLY" | "PLAIN" | "FORMAL";
export interface AiSettings {
  tone: Tone;
  languages: string[];
  signOff: string | null;
  extraInstructions: string | null;
  handoffOnComplaint: boolean;
  handoffOnDiscount: boolean;
  handoffOnRefund: boolean;
  handoffWhenUnsure: boolean;
  provider: string;
  model: string;
}
const LANGUAGES = [
  ["bn", "Bangla"],
  ["en", "English"],
  ["bn-Latn", "Banglish"],
] as const;
const HANDOFFS = [
  ["handoffOnComplaint", "A customer complains or is angry"],
  ["handoffOnDiscount", "Someone asks for a discount or bulk price"],
  ["handoffOnRefund", "A refund or payment dispute comes up"],
  ["handoffWhenUnsure", "The AI is not sure of the answer"],
] as const;

const bangla = (n: number) => n.toLocaleString("bn-BD");
const bnTaka = (paisa: number) => `৳${bangla(Math.round(paisa) / 100)}`;

/** How each tone would answer a price question, written from a real product and delivery charge. */
function example(tone: Tone, p: Product | undefined, deliveryPaisa: number | undefined, signOff: string) {
  if (!p) return null;
  const name = p.name.split(",")[0];
  const price = bnTaka(p.pricePaisa);
  const delivery = deliveryPaisa ? bnTaka(deliveryPaisa) : "";
  const stock = p.stock > 0 && p.stock <= 5 ? ` স্টকে মাত্র ${bangla(p.stock)}টা আছে।` : "";
  const sign = signOff ? ` ${signOff}` : "";
  const answers: Record<Tone, string> = {
    FRIENDLY: `আসসালামু আলাইকুম! ${name} এর দাম মাত্র ${price}।${delivery && ` ঢাকায় ডেলিভারি ${delivery},`} ক্যাশ অন ডেলিভারি আছে।${stock} নিবেন?${sign}`,
    PLAIN: `${name} এর দাম ${price}।${delivery && ` ঢাকায় ডেলিভারি চার্জ ${delivery}।`}${stock}${sign}`,
    FORMAL: `আসসালামু আলাইকুম। ${name} এর মূল্য ${price}।${delivery && ` ঢাকার ভিতরে ডেলিভারি চার্জ ${delivery}।`}${stock} ধন্যবাদ।${sign}`,
  };
  return { question: `${name} এর দাম কত?`, answer: answers[tone] };
}

export function AiVoice({ settings: s, editable }: { settings: AiSettings; editable: boolean }) {
  const [tone, setTone] = useState(s.tone);
  const [languages, setLanguages] = useState(s.languages);
  const [signOff, setSignOff] = useState(s.signOff ?? "");
  const [extra, setExtra] = useState(s.extraInstructions ?? "");
  const [handoffs, setHandoffs] = useState<Record<string, boolean>>(() => Object.fromEntries(HANDOFFS.map(([k]) => [k, s[k]])));
  const products = useProducts().data ?? [];
  const zones = useApi<{ chargePaisa: number }[]>("/delivery-zones", { staleTime: 60_000 }).data ?? [];
  const product = products.find((p) => p.active && p.stock > 0) ?? products.find((p) => p.active);

  const save = useAction(() => api.patch("/ai/settings", { tone, languages, signOff: signOff.trim() || null, extraInstructions: extra.trim() || null, ...handoffs }), { refresh: ["ai"], done: "Saved." });
  const changed = tone !== s.tone || signOff !== (s.signOff ?? "") || extra !== (s.extraInstructions ?? "") || languages.length !== s.languages.length || languages.some((l) => !s.languages.includes(l)) || HANDOFFS.some(([k]) => handoffs[k] !== s[k]);

  return (
    <div className="grid items-start gap-x-12 gap-y-10 lg:grid-cols-2">
      <div className="grid gap-8">
        <section className="grid gap-4">
          <h2 className="text-lg">Voice</h2>
          <fieldset disabled={!editable} className="grid gap-4">
            <div className="grid gap-1.5">
              <span className="text-sm font-medium text-ink-2">Tone</span>
              <Segmented
                label="Tone"
                className="justify-self-start"
                value={tone}
                onChange={setTone}
                options={[
                  ["FRIENDLY", "Friendly"],
                  ["PLAIN", "Plain"],
                  ["FORMAL", "Formal"],
                ]}
              />
              <span className="text-xs text-muted">The example beside this rewrites as you switch.</span>
            </div>
            <div className="grid gap-1.5">
              <span className="text-sm font-medium text-ink-2">Reply in</span>
              <div className="flex flex-wrap gap-2">
                {LANGUAGES.map(([key, label]) => (
                  <Check key={key} checked={languages.includes(key)} onChange={() => setLanguages(languages.includes(key) ? languages.filter((l) => l !== key) : [...languages, key])}>
                    {label}
                  </Check>
                ))}
              </div>
              <span className="text-xs text-muted">The AI answers in the language the customer wrote in.</span>
            </div>
            <TextField label="Sign off with" maxLength={80} placeholder="Team Example Shop" value={signOff} onChange={(e) => setSignOff(e.target.value)} />
            <TextareaField label="Anything else it should follow" maxLength={2000} value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="Always ask for the size before taking an order." />
          </fieldset>
        </section>
        <section className="grid gap-2">
          <h2 className="text-lg">Hand over to your team when</h2>
          <ul className="grid">
            {HANDOFFS.map(([key, label]) => (
              <li key={key} className="flex items-center justify-between gap-4 border-b border-rule py-1 text-sm">
                <span>{label}</span>
                <Switch checked={handoffs[key]} disabled={!editable} label={label} onChange={(on) => setHandoffs({ ...handoffs, [key]: on })} />
              </li>
            ))}
          </ul>
        </section>
        {editable && (
          <div className="flex items-center gap-3">
            <Button disabled={!changed} busy={save.busy} onClick={() => (languages.length ? void save.run() : toast("Pick at least one language to reply in."))}>
              Save changes
            </Button>
            {changed && <span className="text-sm text-muted">Not saved yet</span>}
          </div>
        )}
      </div>
      <div className="grid gap-10">
        <Playground tone={tone} example={example(tone, product, zones[0]?.chargePaisa, signOff.trim())} demo={s.provider === "mock"} />
        <Knowledge editable={editable} />
      </div>
    </div>
  );
}

