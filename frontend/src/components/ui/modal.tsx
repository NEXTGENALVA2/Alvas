"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/cn";
import { IconButton } from "./button";

const widths = { sm: "w-[min(440px,calc(100vw-24px))]", md: "w-[min(560px,calc(100vw-24px))]", lg: "w-[min(760px,calc(100vw-24px))]", xl: "w-[min(1040px,calc(100vw-24px))]" };

/**
 * A dialog on top of the page. Render it when it should be open; it calls onClose when the person leaves.
 * The browser's own <dialog> keeps the keyboard inside, closes on Escape and gives focus back afterwards.
 */
export function Modal({ title, onClose, size = "md", children, className }: { title: ReactNode; onClose: () => void; size?: keyof typeof widths; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return createPortal(
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={cn("max-h-[calc(100dvh-32px)] flex-col overflow-hidden rounded-card bg-paper p-0 text-ink shadow-modal backdrop:bg-ink/40 open:flex open:animate-arrive", widths[size])}
      onClose={onClose}
      onMouseDown={(e) => {
        // A press on the dimmed area around the dialog, not one that started inside it.
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
      // React events bubble through portals: keep the dialog's own clicks and submits out of the row or form that opened it.
      onClick={(e) => e.stopPropagation()}
      onSubmit={(e) => e.stopPropagation()}
    >
      <header className="flex items-center justify-between gap-3 border-b border-rule py-2 pr-2 pl-5">
        <h2 id={titleId} className="min-w-0 text-lg">
          {title}
        </h2>
        <IconButton icon="i-x" label="Close" onClick={() => ref.current?.close()} />
      </header>
      <div className={cn("grid min-h-0 grid-cols-[minmax(0,1fr)] content-start gap-3 overflow-y-auto overscroll-contain p-5", className)}>{children}</div>
    </dialog>,
    document.body,
  );
}

/** Buttons at the bottom of a dialog or form. */
export function Actions({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("mt-1 flex flex-wrap items-center gap-2", className)}>{children}</div>;
}
