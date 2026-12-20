import type { ReactNode } from "react";
import { LogoLink } from "@/components/brand";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh grid-rows-[auto_minmax(0,1fr)] surface-desk">
      <header className="px-5 py-5 lg:px-8">
        <LogoLink href="/" label="Dakghor home" />
      </header>
      <main className="grid place-items-center px-4 pb-16">{children}</main>
    </div>
  );
}
