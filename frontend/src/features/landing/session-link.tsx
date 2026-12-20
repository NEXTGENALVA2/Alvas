"use client";

import { ButtonLink } from "@/components/ui/button";
import { useSignedIn } from "@/lib/session";

/** "Log in", or "Open your shop" for people who already are. */
export function SessionLink() {
  const signedIn = useSignedIn();
  return (
    <ButtonLink href={signedIn ? "/start" : "/login"} variant="quiet" size="sm">
      {signedIn ? "Open your shop" : "Log in"}
    </ButtonLink>
  );
}
