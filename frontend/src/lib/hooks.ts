"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

/** The value, once it has stopped changing for a moment. For search boxes. */
export function useDebounced<T>(value: T, ms = 250): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return settled;
}

/** Filters kept in the address bar, so a view can be bookmarked, shared and reached with the back button. */
export function useUrlState() {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const href = useCallback(
    (changes: Record<string, string | number | null | undefined>, path = pathname) => {
      const p = new URLSearchParams(params);
      for (const [k, v] of Object.entries(changes)) {
        if (v === null || v === undefined || v === "") p.delete(k);
        else p.set(k, String(v));
      }
      const qs = p.toString();
      return qs ? `${path}?${qs}` : path;
    },
    [params, pathname],
  );
  const set = useCallback((changes: Record<string, string | number | null | undefined>) => router.replace(href(changes), { scroll: false }), [router, href]);
  return { get: (key: string) => params.get(key) ?? "", href, set };
}

export function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (notify) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", notify);
      return () => m.removeEventListener("change", notify);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** The time now, updated every `ms`. For timers and countdowns. */
export function useNow(ms: number, active = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms, active]);
  return now;
}

/** A small setting remembered in this browser. */
export function useStored(key: string, initial: string): [string, (value: string) => void] {
  const value = useSyncExternalStore(
    (notify) => {
      const on = (e: Event) => {
        if (!(e instanceof StorageEvent) || e.key === key) notify();
      };
      window.addEventListener("storage", on);
      window.addEventListener(`stored:${key}`, on);
      return () => {
        window.removeEventListener("storage", on);
        window.removeEventListener(`stored:${key}`, on);
      };
    },
    () => window.localStorage.getItem(key) ?? initial,
    () => initial,
  );
  const save = useCallback(
    (next: string) => {
      window.localStorage.setItem(key, next);
      window.dispatchEvent(new Event(`stored:${key}`));
    },
    [key],
  );
  return [value, save];
}
