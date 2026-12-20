"use client";

import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ApiError } from "@/lib/api";
import { Button } from "./button";
import { Empty, PageSkeleton, Page, Skeleton } from "./page";

/** Waiting, failed or ready: draws the right one for a request. */
export function Loaded<T>({ query, children, page, skeleton }: { query: UseQueryResult<T, Error>; children: (data: T) => ReactNode; /** The request fills the whole page. */ page?: boolean; skeleton?: ReactNode }) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.isError) {
    const box = <LoadError error={query.error} retry={() => void query.refetch()} />;
    return page ? <Page>{box}</Page> : box;
  }
  if (skeleton !== undefined) return <>{skeleton}</>;
  return page ? <PageSkeleton /> : <Skeleton lines={4} />;
}

export function LoadError({ error, retry }: { error: Error; retry?: () => void }) {
  const denied = error instanceof ApiError && error.status === 403;
  return (
    <Empty
      title={denied ? "You don't have access to this" : "This didn't load"}
      action={
        !denied && retry ? (
          <Button variant="quiet" size="sm" onClick={retry}>
            Try again
          </Button>
        ) : undefined
      }
    >
      {error.message}
    </Empty>
  );
}
