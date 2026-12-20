"use client";

import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { useUrlState } from "@/lib/hooks";
import { isMonth, monthName, RANGES, rangeDays, shiftMonth, thisMonth, type RangeKey } from "@/lib/period";
import { Input, Select } from "./form";
import { Icon } from "./icon";

/** The month in the address (`?m=2026-12`), or this month. */
export function useMonth() {
  const asked = useUrlState().get("m");
  const [now] = useState(thisMonth);
  return { month: isMonth(asked) ? asked : now, now };
}

/** Back and forward one month. The future is closed unless `ahead` allows some months. */
export function MonthNav({ month, now, ahead = 0 }: { month: string; now: string; ahead?: number }) {
  const { href } = useUrlState();
  const arrow = "inline-grid size-11 place-items-center rounded-input text-ink-2 hover:bg-paper-3/60 lg:size-9";
  const next = shiftMonth(month, 1);
  return (
    <nav aria-label="Month" className="inline-flex items-center">
      <Link href={href({ m: shiftMonth(month, -1) })} scroll={false} aria-label="Previous month" className={arrow}>
        <Icon name="i-back" size={16} />
      </Link>
      <strong className="min-w-32 text-center text-sm font-medium">{monthName(month)}</strong>
      {next <= shiftMonth(now, ahead) ? (
        <Link href={href({ m: next === now ? null : next })} scroll={false} aria-label="Next month" className={arrow}>
          <Icon name="i-back" size={16} className="-scale-x-100" />
        </Link>
      ) : (
        <span className={cn(arrow, "invisible")} />
      )}
    </nav>
  );
}

/** The dates a report covers, kept in the address as `?p=30d` or `?p=custom&from=...&to=...`. */
export function useRange() {
  const { get } = useUrlState();
  const key = RANGES.some(([k]) => k === get("p")) ? (get("p") as RangeKey) : "month";
  const days = rangeDays(key);
  return { key, from: (key === "custom" && get("from")) || days.from, to: (key === "custom" && get("to")) || days.to };
}

export function RangePicker() {
  const { set } = useUrlState();
  const { key, from, to } = useRange();
  return (
    <div className="flex flex-wrap gap-2">
      <Select small className="w-auto" aria-label="Dates" value={key} onChange={(e) => set({ p: e.target.value === "month" ? null : e.target.value, from: e.target.value === "custom" ? from : null, to: e.target.value === "custom" ? to : null })} options={RANGES} />
      {key === "custom" && (
        <>
          <Input small className="w-auto" type="date" aria-label="From" value={from} max={to} onChange={(e) => e.target.value && set({ from: e.target.value })} />
          <Input small className="w-auto" type="date" aria-label="To" value={to} min={from} onChange={(e) => e.target.value && set({ to: e.target.value })} />
        </>
      )}
    </div>
  );
}
