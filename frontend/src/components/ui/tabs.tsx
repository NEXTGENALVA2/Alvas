import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { num } from "@/lib/format";

export interface TabItem<K extends string = string> {
  key: K;
  label: ReactNode;
  count?: number | null;
  href?: string;
}

const tab = "relative inline-flex min-h-10 items-center gap-1 rounded-input px-3 text-sm font-medium whitespace-nowrap text-muted transition-colors hover:bg-paper-2 hover:text-ink aria-[current]:bg-paper-3 aria-[current]:text-ink lg:min-h-8";

/** A row of views over the same data. Items with an href are links, so each view has its own address. */
export function Tabs<K extends string>({ label, items, value, onChange, className }: { label: string; items: TabItem<K>[]; value: K; onChange?: (key: K) => void; className?: string }) {
  return (
    <nav aria-label={label} className={cn("-mx-1 flex gap-0.5 overflow-x-auto px-1 scrollbar-none", className)}>
      {items.map((t) => {
        const body = (
          <>
            {t.label}
            {t.count != null && <span className="fig text-xs text-muted">{num(t.count)}</span>}
          </>
        );
        const current = t.key === value ? "page" : undefined;
        return t.href ? (
          <Link key={t.key} href={t.href} scroll={false} aria-current={current} className={tab}>
            {body}
          </Link>
        ) : (
          <button key={t.key} type="button" aria-current={current && "true"} className={tab} onClick={() => onChange?.(t.key)}>
            {body}
          </button>
        );
      })}
    </nav>
  );
}
