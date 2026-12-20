"use client";

import { useRouter } from "next/navigation";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";

type Head = ReactNode | { label: ReactNode; num?: boolean; hidden?: boolean; className?: string };
const isCell = (h: Head): h is { label: ReactNode; num?: boolean; hidden?: boolean; className?: string } => typeof h === "object" && h !== null && "label" in h;

/** A data table. On phones each row turns into a small two-column card, unless `scroll` keeps it as a sideways-scrolling table. */
export function Table({ head, children, className, scroll, caption }: { head: Head[]; children: ReactNode; className?: string; scroll?: boolean; caption?: string }) {
  return (
    <div className="relative min-w-0 overflow-x-auto">
      <table
        className={cn(
          "w-full border-collapse text-sm",
          "[&_td]:border-b [&_td]:border-rule [&_td]:px-3 [&_td]:py-2.5 [&_td]:align-middle [&_td:first-child]:pl-0 [&_td:last-child]:pr-0",
          !scroll &&
            "max-lg:[&_thead]:sr-only max-lg:[&_tr]:grid max-lg:[&_tr]:grid-cols-[minmax(0,1fr)_auto] max-lg:[&_tr]:items-center max-lg:[&_tr]:gap-x-3 max-lg:[&_tr]:gap-y-1 max-lg:[&_tr]:border-b max-lg:[&_tr]:border-rule max-lg:[&_tr]:py-3 max-lg:[&_td]:border-0 max-lg:[&_td]:p-0",
          className,
        )}
      >
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr>
            {head.map((h, i) => {
              const cell = isCell(h) ? h : { label: h };
              return (
                <th key={i} scope="col" className={cn("border-b border-rule-2 px-3 py-2 text-left text-xs font-medium whitespace-nowrap text-muted first:pl-0 last:pr-0", cell.num && "text-right", cell.className)}>
                  {cell.hidden ? <span className="sr-only">{cell.label}</span> : cell.label}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

const INTERACTIVE = "a,button,input,select,textarea,label,dialog,summary";

/** A row. With `href` or `onOpen` the whole row is clickable; keep a real link or button in it for the keyboard. */
export function Tr({ href, onOpen, selected, className, children, ...rest }: { href?: string; onOpen?: () => void; selected?: boolean } & ComponentProps<"tr">) {
  const router = useRouter();
  const clickable = Boolean(href || onOpen);
  return (
    <tr
      aria-selected={selected}
      className={cn("transition-colors", clickable && "cursor-pointer hover:bg-paper-2", selected && "bg-paper-2", className)}
      onClick={
        clickable
          ? (e) => {
              if ((e.target as HTMLElement).closest(INTERACTIVE)) return;
              if (href) router.push(href, { scroll: false });
              else onOpen?.();
            }
          : undefined
      }
      {...rest}
    >
      {children}
    </tr>
  );
}

export function Td({ num, muted, wideOnly, className, ...rest }: { num?: boolean; muted?: boolean; wideOnly?: boolean } & ComponentProps<"td">) {
  return <td className={cn(num && "text-right font-mono text-[0.94em] tabular-nums", muted && "text-muted", wideOnly && "max-lg:hidden", className)} {...rest} />;
}
