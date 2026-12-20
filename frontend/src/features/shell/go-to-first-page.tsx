"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { PageSkeleton } from "@/components/ui/page";
import { homePath } from "@/lib/nav";
import { useSession } from "@/lib/session";

export function GoToFirstPage() {
  const { can } = useSession();
  const router = useRouter();
  const path = homePath(can);
  useEffect(() => router.replace(path), [router, path]);
  return <PageSkeleton />;
}
