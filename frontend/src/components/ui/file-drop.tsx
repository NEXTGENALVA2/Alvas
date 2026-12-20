"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { Icon } from "./icon";

/** A big target to drop a file on, or to click and choose one. */
export function FileDrop({ label, accept, file, onFile, disabled, className }: { label: string; accept?: string; file?: File | null; onFile: (file: File) => void; disabled?: boolean; className?: string }) {
  const [over, setOver] = useState(false);
  const take = (f: File | undefined) => {
    if (f && !disabled) onFile(f);
  };
  return (
    <label
      className={cn(
        "relative flex min-h-24 cursor-pointer flex-col items-center justify-center gap-2 rounded-card border border-dashed border-rule-2 bg-cotton p-4 text-center text-sm text-ink-2 transition-colors hover:border-ink-2 has-focus-visible:outline-2 has-focus-visible:outline-focus",
        over && "border-ink bg-paper-2",
        disabled && "cursor-not-allowed opacity-55",
        className,
      )}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        take(e.dataTransfer.files[0]);
      }}
    >
      <input
        type="file"
        accept={accept}
        disabled={disabled}
        className="sr-only"
        onChange={(e) => {
          take(e.target.files?.[0]);
          // Choosing the same file again after fixing it should work.
          e.target.value = "";
        }}
      />
      <Icon name={file ? "i-check" : "i-up"} size={20} />
      <span className="wrap-anywhere">{file ? `${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB)` : label}</span>
    </label>
  );
}
