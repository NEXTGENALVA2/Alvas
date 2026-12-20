import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { BrandSplash } from "@/components/brand";
import { AppProviders } from "@/features/shell/providers";

/** Everything behind the login. Search engines have nothing to see here. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<BrandSplash />}>
      <AppProviders>{children}</AppProviders>
    </Suspense>
  );
}
