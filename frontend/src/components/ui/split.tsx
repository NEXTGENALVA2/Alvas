import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Icon } from "./icon";

/**
 * A list with the chosen item beside it. On phones only one of the two shows: the list,
 * or the item (when the address names one) with a link back.
 */
export function Split({ list, panel, open, back, label, wide, top, stack }: { list: ReactNode; panel: ReactNode; open: boolean; back: string; label: string; wide?: boolean; /** Page title and filters above both. */ top?: ReactNode; /** The panel has something to show even when nothing is open: on phones it goes under the list. */ stack?: boolean }) {
  return (
    <>
      {top && <div className={cn("grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5 lg:gap-6", open && "max-lg:hidden")}>{top}</div>}
      <div className={cn("grid items-start gap-6 xl:gap-8", wide ? "lg:grid-cols-[minmax(0,1fr)_minmax(360px,440px)]" : "lg:grid-cols-[minmax(0,1fr)_minmax(320px,380px)]")}>
        <div className={cn("min-w-0", open && "max-lg:hidden")}>{list}</div>
        <aside aria-label={label} className={cn("min-w-0 rounded-card surface-desk p-4 lg:sticky lg:top-4 lg:p-5", !open && !stack && "max-lg:hidden")}>
          <Link href={back} scroll={false} className={cn("mb-3 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium no-underline lg:hidden", !open && "hidden")}>
            <Icon name="i-back" size={16} />
            Back to the list
          </Link>
          {panel}
        </aside>
      </div>
    </>
  );
}
