import Link from "next/link";
import { cn } from "@/lib/cn";

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-xl font-semibold tracking-[-0.03em]", className)}>
      <span aria-hidden="true" className="inline-block size-6.5 rounded-[7px] bg-accent-2 shadow-[inset_0_-3px_0_oklch(0%_0_0/0.15)]" />
      Dakghor
    </span>
  );
}

export function LogoLink({ href, className, label }: { href: string; className?: string; label: string }) {
  return (
    <Link href={href} aria-label={label} className={cn("no-underline", className)}>
      <Logo />
    </Link>
  );
}

/** Shown for the moment it takes to load the session. */
export function BrandSplash() {
  return (
    <div className="grid min-h-dvh place-items-center" role="status">
      <span className="animate-shimmer">
        <Logo />
      </span>
      <span className="sr-only">Loading your shop</span>
    </div>
  );
}
