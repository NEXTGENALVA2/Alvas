import type { IconName } from "./icon-names";
import { ICON_NAMES } from "./icon-names";
import { cn } from "@/lib/cn";

export type { IconName };
const known = new Set<string>(ICON_NAMES);

/** One symbol from the shared sprite (public/icons.svg). Decorative: put the meaning in the text or aria-label next to it. */
export function Icon({ name, size = 18, className }: { name: IconName | (string & {}); size?: number; className?: string }) {
  return (
    <svg width={size} height={size} aria-hidden="true" className={cn("shrink-0", className)}>
      <use href={`/icons.svg#${known.has(name) ? name : "ch-web"}`} />
    </svg>
  );
}
