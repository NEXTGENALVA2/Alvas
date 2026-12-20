"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

/** A button that opens a small panel under it. Closes on Escape, on a click outside, and after a choice. */
export function Menu({ trigger, children, className, align = "end" }: { trigger: (props: { onClick: () => void; "aria-expanded": boolean; "aria-haspopup": "menu" }) => ReactNode; children: (close: () => void) => ReactNode; className?: string; align?: "start" | "end" }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      box.current?.querySelector<HTMLElement>("[aria-haspopup]")?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={box} className="relative">
      {trigger({ onClick: () => setOpen((o) => !o), "aria-expanded": open, "aria-haspopup": "menu" })}
      {open && <div className={cn("absolute top-[calc(100%+6px)] z-40 grid min-w-48 animate-arrive rounded-card bg-cotton p-1 shadow-lift", align === "end" ? "right-0" : "left-0", className)}>{children(() => setOpen(false))}</div>}
    </div>
  );
}

const item = "flex min-h-11 w-full items-center gap-2 rounded-input px-3 text-left text-sm text-ink no-underline hover:bg-paper-2 disabled:opacity-55 lg:min-h-9";
export function MenuLink({ href, onClick, children }: { href: string; onClick?: () => void; children: ReactNode }) {
  return (
    <Link href={href} onClick={onClick} className={item}>
      {children}
    </Link>
  );
}
export function MenuButton({ onClick, children, danger }: { onClick: () => void; children: ReactNode; danger?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={cn(item, danger && "text-error")}>
      {children}
    </button>
  );
}
