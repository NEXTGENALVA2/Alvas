import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Icon, type IconName } from "./icon";

export function Page({ className, wide, children }: { className?: string; wide?: boolean; children: ReactNode }) {
  return <div className={cn("grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-5 px-4 pt-4 pb-12 lg:gap-6 lg:px-10 lg:pt-6 lg:pb-16", !wide && "max-w-[1320px]", className)}>{children}</div>;
}

export function PageHead({ title, children, actions }: { title: ReactNode; children?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="min-w-0 flex-[1_1_44ch]">
        <h1 className="text-2xl">{title}</h1>
        {children && <p className="mt-1 max-w-[70ch] text-sm text-muted">{children}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** A raised white panel. */
export function Card({ className, as: As = "section", children, ...rest }: { className?: string; as?: "section" | "div" | "article" | "li" | "form"; children: ReactNode } & React.HTMLAttributes<HTMLElement>) {
  return (
    <As className={cn("grid min-w-0 content-start gap-3 rounded-card bg-cotton p-4 shadow-edge", className)} {...rest}>
      {children}
    </As>
  );
}

export function SectionHead({ title, actions, as: As = "h2", className }: { title: ReactNode; actions?: ReactNode; as?: "h2" | "h3"; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-2", className)}>
      <As className={As === "h2" ? "text-lg" : "text-base"}>{title}</As>
      {actions && <div className="flex flex-wrap items-center gap-1">{actions}</div>}
    </div>
  );
}

/** Small capital heading above a group. */
export function Overline({ children, as: As = "h3", className }: { children: ReactNode; as?: "h2" | "h3" | "p"; className?: string }) {
  return <As className={cn("text-xs font-semibold tracking-[0.05em] text-muted uppercase", className)}>{children}</As>;
}

export function Empty({ title, children, action, className }: { title: string; children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("grid max-w-[46ch] justify-items-start gap-2 py-8", className)}>
      <h2 className="text-lg">{title}</h2>
      {children && <p className="text-sm text-muted">{children}</p>}
      {action && <div className="mt-1 flex flex-wrap gap-2">{action}</div>}
    </div>
  );
}

const alertTones = { warn: "bg-accent/14 [&>svg]:text-accent-2", hold: "bg-[oklch(95%_0.04_85)] [&>svg]:text-warn", ok: "bg-success/10 [&>svg]:text-success", plain: "bg-paper-2 [&>svg]:text-muted", bad: "bg-error/10 [&>svg]:text-error" };
export function Alert({ title, children, actions, tone = "warn", icon = "i-alert", className }: { title?: ReactNode; children?: ReactNode; actions?: ReactNode; tone?: keyof typeof alertTones; icon?: IconName; className?: string }) {
  return (
    <div role={tone === "bad" || tone === "warn" ? "alert" : "status"} className={cn("flex items-start gap-3 rounded-card p-3 text-sm", alertTones[tone], className)}>
      <Icon name={icon} size={16} className="mt-0.5" />
      <div className="grid min-w-0 flex-1 gap-1">
        {title && <strong className="font-medium">{title}</strong>}
        {children && <div className="text-xs text-ink-2">{children}</div>}
        {actions && <div className="mt-1 flex flex-wrap gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function Note({ icon, children, className }: { icon?: IconName; children: ReactNode; className?: string }) {
  return (
    <p className={cn("flex items-start gap-2 text-sm text-muted", className)}>
      {icon && <Icon name={icon} size={14} className="mt-1" />}
      <span>{children}</span>
    </p>
  );
}

export function Skeleton({ lines = 3, className }: { lines?: number; className?: string }) {
  const widths = ["100%", "86%", "64%"];
  return (
    <span aria-hidden="true" className={cn("grid gap-2", className)}>
      {Array.from({ length: lines }, (_, i) => (
        <i key={i} className="block h-3 animate-shimmer rounded bg-paper-3" style={{ width: widths[i % 3] }} />
      ))}
    </span>
  );
}

export function PageSkeleton({ label = "Loading" }: { label?: string }) {
  return (
    <Page>
      <span className="grid max-w-80 gap-2" aria-hidden="true">
        <i className="block h-6 animate-shimmer rounded bg-paper-3" />
        <i className="block h-3 w-4/5 animate-shimmer rounded bg-paper-3" />
      </span>
      {Array.from({ length: 5 }, (_, i) => (
        <Skeleton key={i} lines={2} />
      ))}
      <span className="sr-only" role="status">
        {label}
      </span>
    </Page>
  );
}

/** Label and value pairs. */
export function Facts({ items, className }: { items: (readonly [ReactNode, ReactNode] | null | false | undefined)[]; className?: string }) {
  return (
    <dl className={cn("grid gap-2 text-sm", className)}>
      {items.map((row, i) =>
        row ? (
          <div key={i} className="flex items-center justify-between gap-4">
            <dt className="text-muted">{row[0]}</dt>
            <dd className="min-w-0 text-right font-medium wrap-anywhere">{row[1]}</dd>
          </div>
        ) : null,
      )}
    </dl>
  );
}

/** A row of headline figures. */
export function Kpis({ items, className }: { items: { label: ReactNode; value: ReactNode; note?: ReactNode; tone?: "good" | "bad" }[]; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]", className)}>
      {items.map((k, i) => (
        <div key={i} className="grid content-start gap-0.5 rounded-card bg-cotton px-4 py-3 shadow-edge">
          <dt className="text-xs text-muted">{k.label}</dt>
          <dd className={cn("text-xl font-semibold tracking-tight tabular-nums", k.tone === "good" && "text-success", k.tone === "bad" && "text-error")}>{k.value}</dd>
          {k.note && <dd className="text-xs text-muted">{k.note}</dd>}
        </div>
      ))}
    </dl>
  );
}
