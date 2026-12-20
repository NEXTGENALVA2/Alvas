"use client";

import { Icon } from "@/components/ui/icon";
import type { IconName } from "@/components/ui/icon-names";
import { cn } from "@/lib/cn";
import { useApi } from "@/lib/query";
import type { Channel, Platform } from "@/lib/types";

interface PlatformList {
  platforms: Platform[];
}
const FALLBACK: Record<string, string> = { WEB: "Website chat" };

/** Every place a shop can connect, as the backend describes them. */
export function usePlatforms() {
  const { data } = useApi<PlatformList>("/channels/platforms", { staleTime: Infinity });
  const platforms = data?.platforms ?? [];
  return {
    ready: data !== undefined,
    platforms,
    platformOf: (type: string | null | undefined) => platforms.find((p) => p.type === type),
    labelOf: (type: string | null | undefined) => platforms.find((p) => p.type === type)?.label ?? FALLBACK[type ?? ""] ?? (type ? type[0] + type.slice(1).toLowerCase() : "Channel"),
  };
}

/** The pages, accounts and numbers this shop has connected. */
export const useChannels = () => useApi<Channel[]>("/channels", { staleTime: 60_000 });

export function PlatformIcon({ type, size = 16, className }: { type: string | null | undefined; size?: number; className?: string }) {
  const { platformOf } = usePlatforms();
  const p = platformOf(type);
  return (
    <span className={cn("inline-flex shrink-0", className)} style={p ? { color: p.color } : undefined}>
      <Icon name={(p?.icon as IconName) ?? "ch-web"} size={size} />
    </span>
  );
}

/** The platform's logo with the page name (or the platform name). */
export function ChannelBadge({ type, name, className }: { type: string | null | undefined; name?: string | null; className?: string }) {
  const { labelOf } = usePlatforms();
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1 text-xs text-muted", className)}>
      <PlatformIcon type={type} size={14} />
      <span className="truncate">{name || labelOf(type)}</span>
    </span>
  );
}
