"use client";

import { useId, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Icon, type IconName } from "./icon";

/** A form that hands over its named fields as trimmed text when it is sent. */
export function Form({ onSubmit, className, children, ...rest }: { onSubmit: (values: Record<string, string>, form: HTMLFormElement) => void; children: ReactNode } & Omit<ComponentProps<"form">, "onSubmit">) {
  return (
    <form
      className={cn("grid min-w-0 gap-3", className)}
      onSubmit={(e) => {
        e.preventDefault();
        const values: Record<string, string> = {};
        for (const [key, value] of new FormData(e.currentTarget)) if (typeof value === "string") values[key] = value.trim();
        onSubmit(values, e.currentTarget);
      }}
      {...rest}
    >
      {children}
    </form>
  );
}

const control =
  "w-full rounded-input border border-rule-2 bg-cotton text-sm text-ink transition-colors placeholder:text-muted hover:border-muted " +
  "focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-focus aria-invalid:border-error disabled:opacity-55 max-lg:text-base";

export const inputClass = cn(control, "min-h-11 px-3 lg:min-h-9.5");
export const smallInputClass = "min-h-10 px-2 text-xs lg:min-h-7.5";

export function Input({ className, small, ...rest }: ComponentProps<"input"> & { small?: boolean }) {
  return <input className={cn(inputClass, small && smallInputClass, className)} {...rest} />;
}

export function Textarea({ className, rows = 3, ...rest }: ComponentProps<"textarea">) {
  return <textarea rows={rows} className={cn(control, "resize-y px-3 py-2", className)} {...rest} />;
}

const chevron =
  "appearance-none bg-no-repeat bg-[right_0.6rem_center] bg-[length:10px] pr-7 bg-[url('data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20viewBox=%220%200%2010%206%22%3E%3Cpath%20d=%22M1%201l4%204%204-4%22%20fill=%22none%22%20stroke=%22%23675d57%22%20stroke-width=%221.5%22%20stroke-linecap=%22round%22%20stroke-linejoin=%22round%22/%3E%3C/svg%3E')]";

export type Options = readonly (readonly [value: string, label: string])[];

export function Select({ className, small, options, placeholder, children, ...rest }: ComponentProps<"select"> & { small?: boolean; options?: Options; placeholder?: string }) {
  return (
    <select className={cn(inputClass, chevron, "truncate", small && smallInputClass, small && "pr-6", className)} {...rest}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options?.map(([value, label]) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
      {children}
    </select>
  );
}

/** Label, control and help text tied together for screen readers. The child receives the id. */
export function Field({ label, help, error, className, hideLabel, children }: { label: ReactNode; help?: ReactNode; error?: string; className?: string; hideLabel?: boolean; children: (props: { id: string; "aria-describedby"?: string; "aria-invalid"?: boolean }) => ReactNode }) {
  const id = useId();
  const helpId = `${id}-help`;
  const described = help || error ? helpId : undefined;
  return (
    <div className={cn("grid min-w-0 content-start gap-1", className)}>
      <label htmlFor={id} className={hideLabel ? "sr-only" : "text-sm font-medium text-ink-2"}>
        {label}
      </label>
      {children({ id, "aria-describedby": described, "aria-invalid": error ? true : undefined })}
      {described && (
        <span id={helpId} className={cn("text-xs", error ? "text-error" : "text-muted")}>
          {error || help}
        </span>
      )}
    </div>
  );
}

/** The common case: a labelled text input. */
export function TextField({ label, help, error, className, hideLabel, inputClassName, ...rest }: { label: ReactNode; help?: ReactNode; error?: string; hideLabel?: boolean; inputClassName?: string } & ComponentProps<"input">) {
  return (
    <Field label={label} help={help} error={error} className={className} hideLabel={hideLabel}>
      {(p) => <Input {...p} className={inputClassName} {...rest} />}
    </Field>
  );
}

export function SelectField({ label, help, error, className, hideLabel, ...rest }: { label: ReactNode; help?: ReactNode; error?: string; hideLabel?: boolean } & ComponentProps<typeof Select>) {
  return (
    <Field label={label} help={help} error={error} className={className} hideLabel={hideLabel}>
      {(p) => <Select {...p} {...rest} />}
    </Field>
  );
}

export function TextareaField({ label, help, error, className, hideLabel, ...rest }: { label: ReactNode; help?: ReactNode; error?: string; hideLabel?: boolean } & ComponentProps<"textarea">) {
  return (
    <Field label={label} help={help} error={error} className={className} hideLabel={hideLabel}>
      {(p) => <Textarea {...p} {...rest} />}
    </Field>
  );
}

export function SearchInput({ label, className, ...rest }: { label: string } & ComponentProps<"input">) {
  return (
    <div className={cn("relative min-w-0", className)}>
      <Icon name="i-search" size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
      <input type="search" aria-label={label} autoComplete="off" className={cn(inputClass, "pl-9")} {...rest} />
    </div>
  );
}

const checkbox = "m-0 size-4 shrink-0 cursor-pointer accent-ink-2";

/** A bare checkbox for table rows. */
export function Checkbox({ label, className, ...rest }: { label: string } & ComponentProps<"input">) {
  return <input type="checkbox" aria-label={label} className={cn(checkbox, className)} {...rest} />;
}

/** A checkbox with its label in a bordered box, so the whole box can be tapped. */
export function Check({ children, help, className, type = "checkbox", ...rest }: { children: ReactNode; help?: ReactNode } & ComponentProps<"input">) {
  return (
    <label
      className={cn(
        "flex min-h-11 items-center gap-2 rounded-input border border-rule-2 bg-cotton px-3 text-sm has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus has-disabled:opacity-55 lg:min-h-9",
        help && "items-start py-2",
        className,
      )}
    >
      <input type={type} className={cn(checkbox, help && "mt-0.5")} {...rest} />
      <span className="grid min-w-0 gap-0.5">
        <span className={help ? "font-medium" : undefined}>{children}</span>
        {help && <span className="text-xs text-muted">{help}</span>}
      </span>
    </label>
  );
}

export function Switch({ checked, onChange, label, children, disabled, className, title }: { checked: boolean; onChange: (on: boolean) => void; label?: string; children?: ReactNode; disabled?: boolean; className?: string; title?: string }) {
  return (
    <label title={title} className={cn("relative inline-flex min-h-11 items-center gap-2 text-sm font-medium lg:min-h-9", disabled && "cursor-not-allowed opacity-55", className)}>
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked} disabled={disabled} aria-label={label} onChange={(e) => onChange(e.target.checked)} />
      <span
        aria-hidden="true"
        className="relative h-5 w-9 shrink-0 rounded-full bg-paper-3 shadow-groove transition-colors duration-200 peer-checked:bg-ink-2 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus after:absolute after:top-0.5 after:left-0.5 after:size-4 after:rounded-full after:bg-cotton after:shadow-stock after:transition-transform after:duration-200 after:content-[''] peer-checked:after:translate-x-4"
      />
      {children}
    </label>
  );
}

/** A short row of choices where one is always picked. */
export function Segmented<T extends string>({ label, value, options, onChange, small, className, full, disabled }: { label: string; value: T; options: readonly (readonly [T, ReactNode, IconName?])[]; onChange: (value: T) => void; small?: boolean; className?: string; full?: boolean; disabled?: boolean }) {
  const name = useId();
  return (
    <fieldset disabled={disabled} className={cn("inline-flex max-w-full gap-0.5 overflow-x-auto rounded-panel bg-paper-2 p-0.5 shadow-groove scrollbar-none disabled:opacity-60", full && "flex w-full", className)}>
      <legend className="sr-only">{label}</legend>
      {options.map(([key, text, icon]) => (
        <label
          key={key}
          className={cn(
            "relative inline-flex items-center justify-center gap-1.5 rounded-[9px] px-4 text-sm font-medium whitespace-nowrap text-muted transition-colors hover:text-ink has-checked:bg-cotton has-checked:text-ink has-checked:shadow-stock has-focus-visible:outline-2 has-focus-visible:outline-offset-1 has-focus-visible:outline-focus",
            small ? "min-h-9 px-2.5 text-xs lg:min-h-7" : "min-h-10 lg:min-h-9",
            full && "flex-1 px-2",
          )}
        >
          <input type="radio" name={name} value={key} checked={value === key} onChange={() => onChange(key)} className="sr-only" />
          {icon && <Icon name={icon} size={14} />}
          {text}
        </label>
      ))}
    </fieldset>
  );
}

/** Fields side by side on wide screens, stacked on phones. */
export function FieldRow({ cols = 2, className, children }: { cols?: 2 | 3 | 4; className?: string; children: ReactNode }) {
  return <div className={cn("grid items-start gap-3", cols === 2 && "sm:grid-cols-2", cols === 3 && "sm:grid-cols-3", cols === 4 && "grid-cols-2 sm:grid-cols-4", className)}>{children}</div>;
}
