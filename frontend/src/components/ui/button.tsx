import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Icon, type IconName } from "./icon";

export type ButtonVariant = "ink" | "quiet" | "plain" | "danger" | "board";
type Size = "sm" | "md" | "lg";

const base =
  "relative inline-flex items-center justify-center gap-2 rounded-card border font-medium leading-none whitespace-nowrap no-underline select-none " +
  "transition-[transform,background-color,box-shadow] duration-150 ease-out active:translate-y-px " +
  "disabled:opacity-55 disabled:active:translate-y-0 aria-disabled:opacity-55 aria-disabled:pointer-events-none";

const variants: Record<ButtonVariant, string> = {
  ink: "border-board bg-board text-board-type shadow-cast hover:bg-ink-2 hover:-translate-y-px disabled:hover:translate-y-0",
  quiet: "border-transparent bg-cotton text-ink shadow-stock hover:-translate-y-px hover:shadow-lift disabled:hover:translate-y-0",
  plain: "border-transparent bg-transparent text-ink-2 hover:bg-paper-3/60",
  danger: "border-transparent bg-cotton text-error shadow-stock hover:-translate-y-px hover:shadow-lift disabled:hover:translate-y-0",
  /** For dark surfaces: the bulk bar and toasts. */
  board: "border-board-type/30 bg-transparent text-board-type hover:bg-board-type/10",
};
const sizes: Record<Size, string> = {
  sm: "min-h-11 px-3 text-sm lg:min-h-8.5",
  md: "min-h-11 px-4 text-sm lg:min-h-9.5",
  lg: "min-h-12 px-6 text-base",
};

export const buttonClass = (variant: ButtonVariant = "ink", size: Size = "md", className?: string) => cn(base, variants[variant], sizes[size], className);

interface Look {
  variant?: ButtonVariant;
  size?: Size;
  icon?: IconName;
  children?: ReactNode;
}

export function Button({ variant = "ink", size = "md", icon, busy, className, children, type = "button", disabled, ...rest }: Look & ComponentProps<"button"> & { busy?: boolean }) {
  return (
    <button type={type} className={buttonClass(variant, size, cn(busy && "busy-ring cursor-progress", className))} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {icon && <Icon name={icon} size={size === "sm" ? 14 : 16} />}
      {children}
    </button>
  );
}

export function ButtonLink({ variant = "ink", size = "md", icon, className, children, ...rest }: Look & ComponentProps<typeof Link>) {
  return (
    <Link className={buttonClass(variant, size, className)} {...rest}>
      {icon && <Icon name={icon} size={size === "sm" ? 14 : 16} />}
      {children}
    </Link>
  );
}

/** A square button with only an icon, so it always needs a label. */
export function IconButton({ icon, label, size = 18, className, busy, disabled, type = "button", ...rest }: { icon: IconName; label: string; size?: number; busy?: boolean } & ComponentProps<"button">) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      aria-busy={busy || undefined}
      disabled={disabled || busy}
      className={cn("relative inline-grid size-11 shrink-0 place-items-center rounded-input text-ink-2 transition-colors hover:bg-paper-3/60 active:translate-y-px disabled:opacity-55 lg:size-9", className)}
      {...rest}
    >
      <Icon name={icon} size={size} />
    </button>
  );
}

/** A button that reads like a link, for small actions inside a sentence. */
export function TextButton({ className, type = "button", ...rest }: ComponentProps<"button">) {
  return <button type={type} className={cn("inline-flex items-center gap-1 font-medium text-ink-2 underline decoration-rule-2 underline-offset-3 hover:decoration-accent-2 disabled:opacity-55", className)} {...rest} />;
}
