"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ButtonLink, IconButton } from "@/components/ui/button";
import { Switch } from "@/components/ui/form";
import { Icon } from "@/components/ui/icon";
import { Loaded } from "@/components/ui/loaded";
import { Empty, Kpis, Page, PageHead, SectionHead, Skeleton } from "@/components/ui/page";
import { Split } from "@/components/ui/split";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago, num, plural } from "@/lib/format";
import { useUrlState } from "@/lib/hooks";
import { useAction, useApi, useCache } from "@/lib/query";
import { useSession } from "@/lib/session";
import { RuleEditor } from "./rule-editor";
import { FIRST_TRIGGER, GROUPS, sentence, TRIGGERS, type AutomationMeta, type Rule, type RuleRun, type Trigger } from "./rules";
import { TestBench } from "./test-bench";

export function AutomationScreen() {
  const { id } = useParams<{ id?: string }>();
  const { get } = useUrlState();
  const editable = useSession().can("automation", "manage");
  const rules = useApi<Rule[]>("/automation/rules");
  const meta = useApi<AutomationMeta>("/automation/meta");
  const runs = useApi<RuleRun[]>("/automation/runs?limit=40");
  const rule = rules.data?.find((r) => r.id === id);
  const asked = get("trigger") as Trigger;
  const trigger = asked in TRIGGERS ? asked : "message";

  const panel =
    !meta.data || !rules.data ? (
      <Skeleton lines={6} />
    ) : !id ? (
      <TestBench key={get("try")} meta={meta.data} runs={runs.data ?? []} rule={rules.data.find((r) => r.id === get("try"))} />
    ) : id === "new" || rule ? (
      <RuleEditor key={rule?.id ?? `new-${trigger}`} rule={rule} trigger={trigger} meta={meta.data} runs={runs.data ?? []} editable={editable} />
    ) : (
      <Empty title="This rule is gone">It may have been deleted.</Empty>
    );
  return (
    <Page>
      <Split
        open={Boolean(id)}
        stack
        wide
        back="/automation"
        label={id ? "Rule editor" : "Test and activity"}
        top={
          <>
            <PageHead
              title="Automation"
              actions={
                editable && (
                  <ButtonLink size="sm" icon="i-plus" href="/automation/new" scroll={false}>
                    New rule
                  </ButtonLink>
                )
              }
            >
              Rules that answer, tag and hand chats over on their own, before the AI and without using AI credits.
            </PageHead>
            {meta.data && rules.data && (
              <Kpis
                className="sm:grid-cols-4"
                items={[
                  { label: "Rules on", value: num(rules.data.filter((r) => r.enabled).length), note: `of ${num(rules.data.length)}` },
                  { label: "Ran in the last 7 days", value: num(meta.data.runs7d) },
                  { label: "Could not run", value: num(meta.data.failed7d), tone: meta.data.failed7d ? "bad" : undefined },
                  { label: "Shop's time zone", value: <span className="text-base">{meta.data.timezone}</span> },
                ]}
              />
            )}
          </>
        }
        list={
          <div className="grid gap-8">
            <Loaded query={rules}>{(all) => GROUPS.map((group) => <RuleGroup key={group} group={group} all={all} selected={id} editable={editable} />)}</Loaded>
            {editable && meta.data && <Templates meta={meta.data} />}
          </div>
        }
        panel={panel}
      />
    </Page>
  );
}

function RuleGroup({ group, all, selected, editable }: { group: (typeof GROUPS)[number]; all: Rule[]; selected?: string; editable: boolean }) {
  const cache = useCache();
  const rules = all.filter((r) => TRIGGERS[r.trigger]?.group === group);
  const toggle = useAction((r: Rule, enabled: boolean) => api.patch(`/automation/rules/${r.id}`, { enabled }), {
    refresh: ["automation"],
    done: (_res, r, enabled) => `${r.name} is ${enabled ? "on" : "off"}.`,
  });
  const reorder = useAction((list: Rule[]) => api.post("/automation/rules/reorder", { ids: list.map((r) => r.id) }), { refresh: ["automation"] });
  // Rules are checked from the top, so moving one swaps it with its neighbour in the same group.
  const move = (r: Rule, by: -1 | 1) => {
    const other = rules[rules.indexOf(r) + by];
    const list = all.map((x) => (x === r ? other : x === other ? r : x));
    cache.put("/automation/rules", list);
    void reorder.run(list);
  };
  return (
    <section className="grid gap-2">
      <SectionHead
        title={group}
        actions={
          editable && (
            <ButtonLink size="sm" variant="plain" icon="i-plus" href={`/automation/new?trigger=${FIRST_TRIGGER[group]}`} scroll={false}>
              Add
            </ButtonLink>
          )
        }
      />
      {rules.length ? (
        <ol className="grid gap-2">
          {rules.map((r, i) => (
            <li key={r.id} className={cn("relative flex items-start gap-3 rounded-card bg-cotton p-3 shadow-edge transition-shadow focus-within:shadow-lift hover:shadow-lift", r.id === selected && "outline-2 -outline-offset-2 outline-ink")}>
              <Switch checked={r.enabled} disabled={!editable} label={`${r.name}, on or off`} title={r.enabled ? "On" : "Off"} className="z-10 -my-1.5" onChange={(on) => void toggle.run(r, on)} />
              <div className={cn("min-w-0 flex-1", !r.enabled && "opacity-60")}>
                <Link href={`/automation/${r.id}`} scroll={false} aria-current={r.id === selected || undefined} className="font-medium text-ink no-underline after:absolute after:inset-0">
                  {r.name}
                </Link>
                <p className="mt-0.5 text-sm text-ink-2 wrap-anywhere">{sentence(r)}</p>
                <p className="mt-1 text-xs text-muted">
                  {plural(r.runCount, "run")}
                  {r.lastRunAt && `, last ${ago(r.lastRunAt)}`}
                </p>
              </div>
              {editable && rules.length > 1 && (
                <div className="z-10 -my-1.5 -mr-1.5 grid">
                  <IconButton icon="i-up" size={14} className="size-9 lg:size-7" label={`Check ${r.name} earlier`} disabled={i === 0 || reorder.busy} onClick={() => move(r, -1)} />
                  <IconButton icon="i-down" size={14} className="size-9 lg:size-7" label={`Check ${r.name} later`} disabled={i === rules.length - 1 || reorder.busy} onClick={() => move(r, 1)} />
                </div>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-muted">No rules for {group.toLowerCase()} yet.</p>
      )}
    </section>
  );
}

function Templates({ meta }: { meta: AutomationMeta }) {
  const router = useRouter();
  const add = useAction((key: string) => api.post<Rule>("/automation/rules/from-template", { key }), { refresh: ["automation"], done: (r) => `${r.name} added and on. Check the words.` });
  return (
    <section className="grid gap-3">
      <SectionHead title="Ready-made rules" />
      <ul className="grid gap-3 sm:grid-cols-2">
        {meta.templates.map((t) => (
          <li key={t.key}>
            <button
              type="button"
              disabled={add.busy}
              className="grid h-full w-full content-start gap-1 rounded-card border border-dashed border-rule-2 p-3 text-left transition-colors hover:border-ink-2 hover:bg-cotton disabled:opacity-60"
              onClick={async () => {
                const rule = await add.run(t.key);
                if (rule) router.push(`/automation/${rule.id}`, { scroll: false });
              }}
            >
              <span className="flex items-center gap-1.5 text-xs text-muted">
                <Icon name={TRIGGERS[t.rule.trigger].icon} size={12} />
                {TRIGGERS[t.rule.trigger].short}
              </span>
              <span className="text-sm font-medium">{t.name}</span>
              <span className="text-sm text-muted">{t.description}</span>
              <span className="mt-1 flex items-center gap-1 text-sm font-medium">
                <Icon name="i-plus" size={12} />
                Add
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
