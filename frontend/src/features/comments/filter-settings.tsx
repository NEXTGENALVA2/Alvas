"use client";

import { useState } from "react";
import { Button, IconButton } from "@/components/ui/button";
import { Check, Form, Input, TextareaField } from "@/components/ui/form";
import { Loaded } from "@/components/ui/loaded";
import { Actions } from "@/components/ui/modal";
import { Alert, Overline } from "@/components/ui/page";
import { api } from "@/lib/api";
import { useAction, useApi } from "@/lib/query";
import { useSession } from "@/lib/session";

interface Filters {
  hidePhones: boolean;
  phoneToLead: boolean;
  phoneDm: string;
  hideLinks: boolean;
  hideProfanity: boolean;
  hideSpam: boolean;
  hideCompetitors: boolean;
  competitors: string[];
  blockWords: string[];
  allowWords: string[];
  complaintsToReview: boolean;
  skipTagOnly: boolean;
}
interface Verdict {
  action: "hide" | "review" | "skip" | "pass";
  category: string;
  reason: string | null;
  phone?: string;
  signals: string[];
}
const VERDICT = { hide: ["Hidden", "bad"], review: ["Sent to you", "hold"], skip: ["Left alone, no reply", "plain"], pass: ["Answered by your rules and the AI", "ok"] } as const;

type Switches = { [K in keyof Filters]: Filters[K] extends boolean ? K : never }[keyof Filters];
const RULES: readonly (readonly [Switches, string, string?])[] = [
  ["hidePhones", "Hide phone numbers", "Protects the customer; other sellers cannot copy the number."],
  ["phoneToLead", "Save the number as a lead", "Adds the person to Leads with the number."],
  ["hideLinks", "Hide links", "Other shops' pages, scam links."],
  ["hideProfanity", "Hide bad language", "Bangla, Banglish and English."],
  ["hideSpam", "Hide spam", "“Inbox me”, “earn money”, page promotions."],
  ["complaintsToReview", "Send complaints to a person", "“Fake”, “taka ferot”: the AI does not answer these in public."],
  ["skipTagOnly", "No reply to tags and emoji", "Comments that only tag friends or are only emoji."],
  ["hideCompetitors", "Hide competitor names"],
];
const toList = (text: string) => text.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);

/** The rules that run on every new comment before the AI, with a box to try them. */
export function FilterSettings({ onClose }: { onClose: () => void }) {
  const filters = useApi<Filters>("/comments/filters", { staleTime: 60_000 });
  return (
    <div className="grid gap-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg">Comment filter</h2>
          <p className="text-xs text-muted">Runs on every new comment, before the AI</p>
        </div>
        <IconButton icon="i-x" label="Close the filter settings" onClick={onClose} />
      </div>
      <Loaded query={filters}>{(f) => <FilterForm initial={f} />}</Loaded>
    </div>
  );
}

function FilterForm({ initial }: { initial: Filters }) {
  const { can } = useSession();
  const editable = can("comments", "manage");
  const [on, setOn] = useState(initial);
  const [dm, setDm] = useState(initial.phoneDm);
  const [words, setWords] = useState({ competitors: initial.competitors.join(", "), blockWords: initial.blockWords.join(", "), allowWords: initial.allowWords.join(", ") });
  const value = (): Filters => ({ ...on, phoneDm: dm, competitors: toList(words.competitors), blockWords: toList(words.blockWords), allowWords: toList(words.allowWords) });
  const put = () => api.put<Filters>("/comments/filters", value());
  const save = useAction(put, { refresh: ["comments"], done: "Filter saved. New comments use it right away." });
  const rerun = useAction(
    async () => {
      await put();
      return api.post<{ checked: number; hidden: number }>("/comments/filters/rerun");
    },
    { refresh: ["comments"], done: (r) => `Checked ${r.checked} waiting comments, hid ${r.hidden}.` },
  );
  const test = useAction((text: string) => api.post<Verdict>("/comments/filters/test", { text, settings: value() }));
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const word = (key: keyof typeof words) => ({ rows: 2, value: words[key], onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setWords({ ...words, [key]: e.target.value }) });
  return (
    <>
      <Form onSubmit={() => save.run()}>
        <fieldset disabled={!editable} className="grid gap-3">
          <div className="grid gap-2">
            {RULES.map(([key, label, help]) => (
              <Check key={key} checked={on[key]} help={help} onChange={(e) => setOn({ ...on, [key]: e.target.checked })}>
                {label}
              </Check>
            ))}
          </div>
          <TextareaField label="Private message after hiding a number" rows={3} value={dm} onChange={(e) => setDm(e.target.value)} help="{name} is the person's first name. Empty sends nothing." />
          <TextareaField label="Competitors" placeholder="Shop names, separated by commas" {...word("competitors")} />
          <TextareaField label="Always hide" placeholder="Words or phrases" {...word("blockWords")} />
          <TextareaField label="Never hide" placeholder="Your brand or product names" help="A comment with one of these stays up even if it has a link or number." {...word("allowWords")} />
        </fieldset>
        {editable ? (
          <Actions>
            <Button type="submit" size="sm" busy={save.busy} disabled={rerun.busy}>
              Save filter
            </Button>
            <Button size="sm" variant="plain" title="Check the last two weeks of waiting comments again" busy={rerun.busy} disabled={save.busy} onClick={() => rerun.run()}>
              Save and apply to recent comments
            </Button>
          </Actions>
        ) : (
          <p className="text-sm text-muted">Only an admin can change the filter.</p>
        )}
      </Form>
      <div className="grid gap-2 border-t border-rule pt-4">
        <Overline>Try a comment</Overline>
        <Form
          className="flex gap-2"
          onSubmit={async ({ text }) => {
            const v = text ? await test.run(text) : undefined;
            if (v) setVerdict(v);
          }}
        >
          <Input name="text" aria-label="Comment text" placeholder="e.g. dam koto? 01712345678" className="min-w-0 flex-1" />
          <Button type="submit" size="sm" variant="quiet" busy={test.busy}>
            Check
          </Button>
        </Form>
        <div aria-live="polite">
          {verdict && (
            <Alert tone={VERDICT[verdict.action][1]} icon="i-filter" title={VERDICT[verdict.action][0]}>
              {verdict.category}
              {verdict.reason && `, ${verdict.reason}`}
              {verdict.phone && `, number ${verdict.phone} saved as a lead`}
              {verdict.signals.length > 0 && <span className="block text-muted">Found: {verdict.signals.join(", ")}</span>}
            </Alert>
          )}
        </div>
      </div>
    </>
  );
}
