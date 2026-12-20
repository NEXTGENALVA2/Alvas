import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { initials } from "@/lib/format";
import { Icon, type IconName } from "./icon";

export type Tone = "line" | "quiet" | "ok" | "warn" | "bad" | "ink";
const tones: Record<Tone, string> = {
  line: "border-rule-2 text-ink-2",
  quiet: "border-transparent bg-paper-3 text-ink-2",
  ok: "border-transparent bg-success/14 text-success",
  warn: "border-transparent bg-accent/22 text-accent-2",
  bad: "border-transparent bg-error/12 text-error",
  ink: "border-ink text-ink",
};

/** A small status word. */
export function Chip({ tone = "line", icon, className, children, title }: { tone?: Tone; icon?: IconName; className?: string; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={cn("inline-flex min-h-5.5 items-center gap-1 rounded-chip border px-2 text-xs font-medium whitespace-nowrap", tones[tone], className)}>
      {icon && <Icon name={icon} size={12} />}
      {children}
    </span>
  );
}

/** A quick action shaped like a chip. */
export function ChipButton({ icon, active, className, children, type = "button", ...rest }: { icon?: IconName; active?: boolean } & ComponentProps<"button">) {
  return (
    <button
      type={type}
      className={cn("relative inline-flex min-h-9 items-center gap-1 rounded-chip border border-rule-2 bg-cotton px-3 text-xs font-medium text-ink-2 transition-colors hover:border-ink-2 active:translate-y-px disabled:opacity-55 lg:min-h-7.5", active && "border-ink bg-ink text-paper hover:border-ink", className)}
      {...rest}
    >
      {icon && <Icon name={icon} size={12} />}
      {children}
    </button>
  );
}

/** A dark pill with a number: things waiting for attention. */
export function Count({ n, label, className }: { n: number; label?: string; className?: string }) {
  return (
    <span aria-label={label} className={cn("inline-block min-w-5.5 rounded-full bg-board px-1 text-center font-mono text-xs leading-5 text-board-type", className)}>
      {n > 99 ? "99+" : n}
    </span>
  );
}

const avatarSizes = { sm: "size-8 text-xs", md: "size-10 text-xs", lg: "size-14 text-base" };
export function Avatar({ name, size = "md", className }: { name: string; size?: keyof typeof avatarSizes; className?: string }) {
  return (
    <span aria-hidden="true" className={cn("inline-grid shrink-0 place-items-center rounded-full bg-paper-3 font-semibold text-ink-2", avatarSizes[size], className)}>
      {initials(name) || "?"}
    </span>
  );
}

/** A label the shop made for its chats. Colour names come from the API. */
const tagTones: Record<string, string> = {
  gray: "bg-paper-3 text-ink-2",
  red: "bg-[oklch(94%_0.063_25)] text-[oklch(42%_0.14_25)]",
  orange: "bg-[oklch(94%_0.058_55)] text-[oklch(42%_0.11_55)]",
  yellow: "bg-[oklch(94%_0.05_90)] text-[oklch(42%_0.09_90)]",
  green: "bg-[oklch(94%_0.054_150)] text-[oklch(40%_0.11_150)]",
  teal: "bg-[oklch(94%_0.04_190)] text-[oklch(40%_0.08_190)]",
  blue: "bg-[oklch(94%_0.04_250)] text-[oklch(42%_0.13_250)]",
  purple: "bg-[oklch(94%_0.045_300)] text-[oklch(42%_0.13_300)]",
  pink: "bg-[oklch(94%_0.045_350)] text-[oklch(42%_0.13_350)]",
};
export const TAG_COLORS = Object.keys(tagTones);
export function Tag({ color = "gray", children }: { color?: string; children: ReactNode }) {
  return <span className={cn("inline-flex min-h-5 items-center rounded-full px-2 text-2xs font-medium whitespace-nowrap", tagTones[color] ?? tagTones.gray)}>{children}</span>;
}
