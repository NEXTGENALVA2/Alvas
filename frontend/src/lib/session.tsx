"use client";

import { useRouter } from "next/navigation";
import { createContext, use, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { useApi } from "./query";
import { auth } from "./auth-store";
import { setCurrency } from "./format";
import type { Flag, Me, Workspace } from "./types";
import { BrandSplash } from "@/components/brand";
import { LoadError } from "@/components/ui/loaded";

interface Session {
  me: Me;
  workspace: Workspace;
  /** May this login open (or, with "edit", change) a part of the app? "manage" is for set-up, which needs an admin unless the owner chose this person's access by hand. */
  can: (module: string, level?: "view" | "edit" | "manage") => boolean;
  flag: (flag: Flag) => boolean;
}

const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const s = use(SessionContext);
  if (!s) throw new Error("useSession needs a SessionProvider above it");
  return s;
}

const canWith = ({ access, customAccess, role }: Workspace): Session["can"] => (module, level = "view") => {
  const has = access.modules[module] ?? "none";
  if (level === "view") return has !== "none";
  return has === "edit" && (level === "edit" || customAccess || role === "OWNER" || role === "ADMIN");
};

/** undefined while the server draws the page, then whether this browser has a login. */
export const useSignedIn = () => useSyncExternalStore<boolean | undefined>(auth.subscribe, auth.isSignedIn, () => undefined);

/** Loads who is signed in and which shop they work on. Everyone else goes to the sign-in page. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const signedIn = useSignedIn();
  const me = useApi<Me>(signedIn ? "/auth/me" : null, { staleTime: 5 * 60_000 });
  const workspace = useApi<Workspace>(signedIn ? "/workspace" : null);

  useEffect(() => {
    if (signedIn !== false) return;
    const here = window.location.pathname + window.location.search;
    router.replace(here === "/start" ? "/login" : `/login?next=${encodeURIComponent(here)}`);
  }, [signedIn, router]);

  const session = useMemo<Session | null>(() => {
    if (!me.data || !workspace.data) return null;
    const ws = workspace.data;
    // Amounts are formatted in the shop's currency from the first render on.
    setCurrency(ws.currency);
    return { me: me.data, workspace: ws, can: canWith(ws), flag: (f) => Boolean(ws.access.flags[f]) };
  }, [me.data, workspace.data]);

  if (session) return <SessionContext value={session}>{children}</SessionContext>;
  const failed = me.error ?? workspace.error;
  if (signedIn && failed) {
    return (
      <main className="grid min-h-dvh place-items-center p-6">
        <LoadError
          error={failed}
          retry={() => {
            void me.refetch();
            void workspace.refetch();
          }}
        />
      </main>
    );
  }
  return <BrandSplash />;
}
