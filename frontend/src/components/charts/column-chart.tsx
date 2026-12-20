"use client";

import { useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { TextButton } from "@/components/ui/button";
import { Table, Td, Tr } from "@/components/ui/table";
import { cn } from "@/lib/cn";

/** Chart colours are handed out in this order. They were checked to stay apart for colour-blind readers. */
const COLORS = ["bg-chart-1", "bg-chart-2", "bg-chart-3", "bg-chart-4"];

export interface Series {
  key: string;
  name: string;
}
export interface Column {
  key: string;
  /** Under the axis. Leave empty to skip some when there are many. */
  label: string;
  /** In the tooltip and the table: "Monday 14 Dec". */
  title: string;
  values: Record<string, number>;
}

/** A round distance between grid lines: 1, 2, 5, 10, 20, 50... */
function niceStep(rough: number) {
  const power = 10 ** Math.floor(Math.log10(Math.max(rough, 1)));
  return [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power;
}

/**
 * Columns over time, stacked on each other or side by side. Hover, touch or the arrow keys show a column's numbers,
 * and the same numbers are one click away as a table.
 */
export function ColumnChart({ title, series, columns, stacked, format, tick = format, total, className }: { title: string; series: Series[]; columns: Column[]; stacked?: boolean; format: (v: number) => string; /** Shorter numbers for the axis. */ tick?: (v: number) => string; /** Name for the sum of a stack, shown in the tooltip. */ total?: string; className?: string }) {
  const [active, setActive] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const value = (c: Column, s: Series) => c.values[s.key] ?? 0;
  const sum = (c: Column) => series.reduce((n, s) => n + value(c, s), 0);

  const tops = columns.map((c) => (stacked ? sum(c) : Math.max(0, ...series.map((s) => value(c, s)))));
  const lows = columns.map((c) => Math.min(0, ...series.map((s) => value(c, s))));
  const step = niceStep((Math.max(1, ...tops) - Math.min(0, ...lows)) / 3.5);
  const max = Math.ceil(Math.max(1, ...tops) / step) * step;
  const min = Math.floor(Math.min(0, ...lows) / step) * step;
  const ticks = Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => min + i * step);
  const y = (v: number) => ((v - min) / (max - min)) * 100;

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const i = Math.floor(((e.clientX - box.left) / box.width) * columns.length);
    setActive(Math.min(columns.length - 1, Math.max(0, i)));
  };
  const onKey = (e: KeyboardEvent) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (e.key === "Escape") setActive(null);
    if (!move) return;
    e.preventDefault();
    setActive((i) => Math.min(columns.length - 1, Math.max(0, (i ?? (move > 0 ? -1 : columns.length)) + move)));
  };
  const shown = active === null ? undefined : columns[active];

  return (
    <section className={cn("grid min-w-0 content-start gap-3", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-lg">{title}</h2>
        <TextButton className="text-xs" aria-pressed={asTable} onClick={() => setAsTable(!asTable)}>
          {asTable ? "Show the chart" : "Show as a table"}
        </TextButton>
      </div>
      {series.length > 1 && !asTable && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
          {series.map((s, i) => (
            <li key={s.key} className="inline-flex items-center gap-1.5">
              <i aria-hidden="true" className={cn("size-2.5 rounded-[3px]", COLORS[i])} />
              {s.name}
            </li>
          ))}
        </ul>
      )}
      {asTable ? (
        <div className="max-h-72 overflow-y-auto">
          <Table scroll head={["", ...series.map((s) => ({ label: s.name, num: true })), ...(total ? [{ label: total, num: true }] : [])]} caption={title}>
            {columns.map((c) => (
              <Tr key={c.key}>
                <Td>{c.title}</Td>
                {series.map((s) => (
                  <Td key={s.key} num>
                    {format(value(c, s))}
                  </Td>
                ))}
                {total && <Td num>{format(sum(c))}</Td>}
              </Tr>
            ))}
          </Table>
        </div>
      ) : (
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 pt-2">
          <div aria-hidden="true" className="relative grid h-48 justify-items-end text-2xs text-muted tabular-nums">
            {/* The widest label sets the width; the rest are placed by height. */}
            <span className="invisible h-0">{ticks.map(tick).reduce((a, b) => (b.length > a.length ? b : a), "")}</span>
            {ticks.map((t) => (
              <span key={t} className="absolute right-0 translate-y-1/2 leading-none" style={{ bottom: `${y(t)}%` }}>
                {tick(t)}
              </span>
            ))}
          </div>
          <div
            role="img"
            tabIndex={0}
            aria-label={`${title}: ${series.map((s) => s.name).join(", ")}, ${columns[0]?.title ?? ""} to ${columns.at(-1)?.title ?? ""}. Use the arrow keys to read each column, or show it as a table.`}
            className="relative h-48 touch-pan-y"
            onPointerMove={onMove}
            onPointerDown={onMove}
            onPointerLeave={() => setActive(null)}
            onBlur={() => setActive(null)}
            onKeyDown={onKey}
          >
            {ticks.map((t) => (
              <i key={t} aria-hidden="true" className={cn("absolute inset-x-0 border-t", t === 0 ? "border-rule-2" : "border-rule")} style={{ bottom: `${y(t)}%` }} />
            ))}
            <div className="absolute inset-0 flex">
              {columns.map((c, i) => (
                <div key={c.key} className={cn("relative h-full flex-1 transition-colors", i === active && "bg-ink/5")}>
                  {stacked ? <Stack column={c} series={series} y={y} /> : <Group column={c} series={series} y={y} />}
                </div>
              ))}
            </div>
            {shown && active !== null && (
              <Tip at={(active + 0.5) / columns.length} title={shown.title}>
                {series.map((s, i) => (
                  <TipRow key={s.key} color={COLORS[i]} name={s.name} value={format(value(shown, s))} />
                ))}
                {total && <TipRow name={total} value={format(sum(shown))} />}
              </Tip>
            )}
          </div>
          <span />
          <div aria-hidden="true" className="flex pt-1.5 text-2xs text-muted">
            {columns.map((c) => (
              <span key={c.key} className="flex flex-1 justify-center whitespace-nowrap">
                {/* Wider than a thin column, so it may hang over both sides. */}
                <span className="w-0 overflow-visible text-center">
                  <span className="inline-block -translate-x-1/2">{c.label}</span>
                </span>
              </span>
            ))}
          </div>
        </div>
      )}
      <span role="status" className="sr-only">
        {shown && `${shown.title}: ${series.map((s) => `${s.name} ${format(value(shown, s))}`).join(", ")}`}
      </span>
    </section>
  );
}

const bar = "absolute left-1/2 w-[68%] max-w-6 -translate-x-1/2";

/** Parts of a whole on top of each other, with a thin gap of paper between them. */
function Stack({ column, series, y }: { column: Column; series: Series[]; y: (v: number) => number }) {
  const parts = series.map((s, i) => ({ key: s.key, color: COLORS[i], value: column.values[s.key] ?? 0 })).filter((p) => p.value > 0);
  return parts.map((p, i) => {
    const from = parts.slice(0, i).reduce((n, q) => n + q.value, 0);
    const last = i === parts.length - 1;
    const height = y(from + p.value) - y(from);
    return <i key={p.key} className={cn(bar, p.color, last && "rounded-t-[4px]")} style={{ bottom: `${y(from)}%`, height: last ? `${height}%` : `max(0px, calc(${height}% - 2px))` }} />;
  });
}

/** One bar per series, side by side. Losses hang below the line. */
function Group({ column, series, y }: { column: Column; series: Series[]; y: (v: number) => number }) {
  return (
    <div className="absolute inset-y-0 left-1/2 flex w-[76%] -translate-x-1/2 justify-center gap-0.5">
      {series.map((s, i) => {
        const v = column.values[s.key] ?? 0;
        return (
          <span key={s.key} className="relative h-full w-full max-w-6">
            <i className={cn("absolute inset-x-0", COLORS[i], v < 0 ? "rounded-b-[4px]" : "rounded-t-[4px]")} style={{ bottom: `${y(Math.min(0, v))}%`, height: `${Math.abs(y(v) - y(0))}%` }} />
          </span>
        );
      })}
    </div>
  );
}

function Tip({ at, title, children }: { at: number; title: string; children: ReactNode }) {
  return (
    <div className="pointer-events-none absolute bottom-full z-10 mb-1 grid min-w-36 gap-1 rounded-card bg-cotton px-3 py-2 text-xs shadow-lift" style={{ left: `${at * 100}%`, transform: `translateX(-${at * 100}%)` }}>
      <p className="whitespace-nowrap text-muted">{title}</p>
      {children}
    </div>
  );
}
function TipRow({ color, name, value }: { color?: string; name: string; value: string }) {
  return (
    <p className="flex items-center gap-2 whitespace-nowrap">
      <i aria-hidden="true" className={cn("h-0.5 w-3 rounded-full", color)} />
      <strong className="tabular-nums">{value}</strong>
      <span className="text-ink-2">{name}</span>
    </p>
  );
}
