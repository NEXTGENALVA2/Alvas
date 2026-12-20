"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { ConfirmHost } from "@/components/ui/confirm";
import { Toaster } from "@/components/ui/toast";
import { PhoneDock } from "@/features/calls/phone-dock";
import { makeQueryClient } from "@/lib/query";
import { RealtimeProvider } from "@/lib/realtime";
import { SessionProvider, useSession } from "@/lib/session";
import { AppShell } from "./app-shell";

export function AppProviders({ children }: { children: ReactNode }) {
  const [client] = useState(makeQueryClient);
  return (
    <QueryClientProvider client={client}>
      <SessionProvider>
        <Live>{children}</Live>
      </SessionProvider>
      <ConfirmHost />
      <Toaster />
    </QueryClientProvider>
  );
}

function Live({ children }: { children: ReactNode }) {
  const { workspace } = useSession();
  return (
    <RealtimeProvider workspaceId={workspace.id}>
      <AppShell>{children}</AppShell>
      <PhoneDock />
    </RealtimeProvider>
  );
}
