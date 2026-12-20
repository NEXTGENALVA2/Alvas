"use client";

import { keepPreviousData, QueryClient, useInfiniteQuery, useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { api, ApiError } from "./api";
import { toast, toastError } from "@/components/ui/toast";

/** "/orders/12?x=1" -> "orders". Every cached request is filed under the first part of its path. */
const rootOf = (path: string) => path.split(/[/?.]/)[1] ?? path;
const keyOf = (path: string) => [rootOf(path), path] as const;

export function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 20_000,
        // Realtime events refresh what changed; coming back to the tab catches up on the rest.
        refetchOnWindowFocus: true,
        retry: (count, err) => {
          const status = err instanceof ApiError ? err.status : 0;
          if (status === 429) return count < 3;
          return status === 0 || status >= 500 ? count < 2 : false;
        },
        retryDelay: (count, err) => {
          // "Rate limit exceeded, retry in 12 seconds": wait as long as the server asks.
          const asked = /retry in (\d+)/i.exec(err.message);
          return asked ? (Number(asked[1]) + 1) * 1000 : Math.min(1000 * 2 ** count, 8000);
        },
      },
    },
  });
}

export interface ApiQueryOptions<T> {
  /** Keep showing the last result while a new filter loads. */
  keep?: boolean;
  staleTime?: number;
  refetchInterval?: number | false | ((data: T | undefined) => number | false);
}

/** Read from the API and keep it fresh. Pass null to wait. */
export function useApi<T>(path: string | null, { keep, staleTime, refetchInterval }: ApiQueryOptions<T> = {}): UseQueryResult<T, Error> {
  return useQuery<T, Error>({
    queryKey: path ? keyOf(path) : ["off"],
    queryFn: () => api.get<T>(path as string),
    enabled: path !== null,
    placeholderData: keep ? keepPreviousData : undefined,
    ...(staleTime !== undefined ? { staleTime } : {}),
    ...(refetchInterval !== undefined ? { refetchInterval: typeof refetchInterval === "function" ? (q) => refetchInterval(q.state.data) : refetchInterval } : {}),
  });
}

/** Read a long list page by page. `next` finds the cursor in a page; it is sent back as `param`. */
export function useApiPages<T>(path: string | null, { param, next, keep }: { param: string; next: (page: T) => string | null; keep?: boolean }) {
  return useInfiniteQuery({
    queryKey: path ? [...keyOf(path), "pages"] : ["off", "pages"],
    queryFn: ({ pageParam }) => api.get<T>(pageParam ? `${path}${path?.includes("?") ? "&" : "?"}${param}=${encodeURIComponent(pageParam)}` : (path as string)),
    initialPageParam: null as string | null,
    getNextPageParam: next,
    enabled: path !== null,
    placeholderData: keep ? keepPreviousData : undefined,
  });
}

/** Refresh everything cached under these roots ("orders", "dashboard"...), or put a new value straight into the cache. */
export function useCache() {
  const client = useQueryClient();
  return {
    refresh: (...roots: string[]) => Promise.all(roots.map((r) => client.invalidateQueries({ queryKey: [r] }))),
    set: <T>(path: string, update: (old: T) => T) => client.setQueryData<T>(keyOf(path), (old) => (old === undefined ? old : update(old))),
    put: <T>(path: string, value: T) => client.setQueryData<T>(keyOf(path), value),
  };
}

/**
 * Run something that changes data: tracks "busy", shows the API's message if it fails, then refreshes what it touched.
 * `run` resolves to the result, or undefined when it failed (the person has already been told).
 */
export function useAction<F extends (...args: never[]) => Promise<unknown>>(
  fn: F,
  opts: {
    /** Cache roots to reload afterwards. */
    refresh?: string[];
    /** What to tell the person, or a function that works it out from the result. */
    done?: string | ((result: Awaited<ReturnType<F>>, ...args: Parameters<F>) => string | null | undefined);
    onError?: (err: unknown, ...args: Parameters<F>) => void;
  } = {},
) {
  type Result = Awaited<ReturnType<F>>;
  const [busyWith, setBusyWith] = useState<{ arg: unknown } | null>(null);
  const running = useRef(false);
  const { refresh } = useCache();
  const run = async (...args: Parameters<F>): Promise<Result | undefined> => {
    if (running.current) return undefined;
    running.current = true;
    setBusyWith({ arg: args[0] });
    try {
      const result = (await fn(...args)) as Result;
      if (opts.refresh?.length) void refresh(...opts.refresh);
      const message = typeof opts.done === "function" ? opts.done(result, ...args) : opts.done;
      if (message) toast(message);
      return result;
    } catch (err) {
      toastError(err);
      opts.onError?.(err, ...args);
      return undefined;
    } finally {
      running.current = false;
      setBusyWith(null);
    }
  };
  return { run, busy: busyWith !== null, /** Busy with this one row (the first argument of `run`). */ busyOn: (arg: unknown) => busyWith?.arg === arg && busyWith !== null };
}
