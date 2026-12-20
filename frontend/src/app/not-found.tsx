import type { Metadata } from "next";
import { LogoLink } from "@/components/brand";
import { ButtonLink } from "@/components/ui/button";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <div className="grid max-w-md justify-items-start gap-4">
        <LogoLink href="/" label="Dakghor home" />
        <h1 className="text-2xl">This page doesn&apos;t exist</h1>
        <p className="text-muted">The link may be old, or the address has a typing mistake.</p>
        <ButtonLink href="/">Go to the home page</ButtonLink>
      </div>
    </main>
  );
}
