"use client";

import Link from "next/link";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/cn";
import { isoDay, num, time } from "@/lib/format";
import { longDay } from "@/lib/period";
import { firstLine, type PlannedPost } from "./rules";

export interface ExternalPost {
  id: string;
  title: string;
  caption: string | null;
  postedAt: string;
  channel: { name: string; type: string };
}

type Kind = "scheduled" | "published" | "failed" | "external";
interface Item {
  id: string;
  at: string;
  text: string;
  kind: Kind;
  href?: string;
  hint: string;
}
const LOOK: Record<Kind, string> = {
  scheduled: "border-l-ink bg-cotton",
  published: "border-l-success bg-success/10",
  failed: "border-l-accent bg-accent/18",
  external: "border-l-rule-2 bg-paper-3/70 text-ink-2",
};
const LEGEND: readonly (readonly [Kind, string])[] = [
  ["scheduled", "Scheduled"],
  ["published", "Published"],
  ["failed", "Needs attention"],
  ["external", "Posted on the page directly"],
];
const kindOf = (p: PlannedPost): Kind => (p.status === "PUBLISHED" ? "published" : p.status === "FAILED" || p.status === "PARTIAL" ? "failed" : "scheduled");
const WEEK = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** The month as a grid, and as a list of days on phones. */
export function Calendar({ month, planned, external, hrefOf, newOn, today, selected }: { month: string; planned: PlannedPost[]; external: ExternalPost[]; hrefOf: (id: string) => string; newOn: ((day: string) => string) | null; today: string; selected?: string }) {
  const [y, m] = month.split("-").map(Number);
  const first = new Date(y, m - 1, 1);
  const byDay = new Map<string, Item[]>();
  const put = (item: Item) => {
    const key = isoDay(item.at);
    byDay.set(key, [...(byDay.get(key) ?? []), item].sort((a, b) => a.at.localeCompare(b.at)));
  };
  for (const p of planned) {
    const at = p.publishedAt ?? p.scheduledAt;
    if (at) put({ id: p.id, at, text: firstLine(p.caption), kind: kindOf(p), href: hrefOf(p.id), hint: firstLine(p.caption) });
  }
  for (const p of external) put({ id: p.id, at: p.postedAt, text: p.title, kind: "external", hint: `Posted directly on ${p.channel.name}` });

  const start = 1 - first.getDay();
  const weeks = Math.ceil((first.getDay() + new Date(y, m, 0).getDate()) / 7);
  const days = Array.from({ length: weeks * 7 }, (_, i) => isoDay(new Date(y, m - 1, start + i)));
  const listed = days.filter((d) => d.startsWith(month) && byDay.has(d));
  return (
    <section aria-label="Post calendar" className="grid gap-3">
      <div className="max-md:hidden">
        <table className="w-full table-fixed border-separate border-spacing-0 overflow-hidden rounded-card bg-cotton shadow-edge">
          <thead>
            <tr>
              {WEEK.map((d) => (
                <th key={d} scope="col" className="border-b border-rule px-2 py-1.5 text-left text-xs font-medium text-muted">
                  <abbr title={d} className="no-underline">
                    {d.slice(0, 3)}
                  </abbr>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: weeks }, (_, w) => (
              <tr key={w}>
                {days.slice(w * 7, w * 7 + 7).map((d, i) => {
                  const items = byDay.get(d) ?? [];
                  const outside = !d.startsWith(month);
                  return (
                    <td key={d} className={cn("group h-26 border-rule p-1 align-top", w < weeks - 1 && "border-b", i < 6 && "border-r", outside && "bg-paper-2/60")}>
                      <div className="flex min-h-6 items-center justify-between">
                        <time dateTime={d} className={cn("fig grid h-5.5 min-w-5.5 place-items-center rounded-full px-1 text-xs", outside && "text-muted", d === today && "bg-board text-board-type")}>
                          {Number(d.slice(8))}
                        </time>
                        {newOn && d >= today && (
                          <Link href={newOn(d)} scroll={false} aria-label={`New post on ${longDay(d)}`} className="grid size-6 place-items-center rounded-input text-ink-2 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-paper-3 focus-visible:opacity-100 pointer-coarse:opacity-100">
                            <Icon name="i-plus" size={12} />
                          </Link>
                        )}
                      </div>
                      <ul className="grid gap-0.5">
                        {items.slice(0, 3).map((x) => (
                          <li key={x.id}>
                            <CalendarItem item={x} selected={x.id === selected} />
                          </li>
                        ))}
                        {items.length > 3 && <li className="px-1 text-2xs text-muted">{num(items.length - 3)} more</li>}
                      </ul>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="grid gap-3 md:hidden">
        {listed.map((d) => (
          <li key={d} className="grid gap-1">
            <h3 className="text-sm font-medium">{d === today ? "Today" : longDay(d)}</h3>
            {byDay.get(d)?.map((x) => <CalendarItem key={x.id} item={x} large selected={x.id === selected} />)}
          </li>
        ))}
        {!listed.length && <li className="text-sm text-muted">Nothing planned or posted this month.</li>}
      </ul>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        {LEGEND.map(([kind, label]) => (
          <li key={kind} className="flex items-center gap-1.5">
            <i className={cn("h-3 w-3.5 rounded-sm border-l-3 shadow-edge", LOOK[kind])} />
            {label}
          </li>
        ))}
      </ul>
    </section>
  );
}

function CalendarItem({ item: x, large, selected }: { item: Item; large?: boolean; selected?: boolean }) {
  const look = cn("flex min-w-0 gap-1.5 overflow-hidden rounded-[4px] border-l-3 text-ink no-underline shadow-edge", large ? "min-h-11 items-center px-3 text-sm" : "px-1.5 py-0.5 text-2xs", LOOK[x.kind], selected && "outline-2 outline-focus");
  const body = (
    <>
      <span className="fig shrink-0 text-muted">{time(x.at)}</span>
      <span className="truncate">{x.text}</span>
    </>
  );
  return x.href ? (
    <Link href={x.href} scroll={false} title={x.hint} aria-current={selected || undefined} className={cn(look, "hover:shadow-stock")}>
      {body}
    </Link>
  ) : (
    <span title={x.hint} className={look}>
      {body}
    </span>
  );
}
