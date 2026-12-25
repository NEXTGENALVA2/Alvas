import Link from "next/link";
import type { ReactNode } from "react";
import { LogoLink } from "@/components/brand";
import { CONTACT_EMAIL, LEGAL_ADDRESS, LEGAL_NAME, SITE_NAME } from "@/lib/config";

/** Shared layout for the privacy policy, terms and data deletion pages. */
export function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <main className="mx-auto grid max-w-3xl gap-8 px-5 py-10 lg:py-14">
      <header className="grid justify-items-start gap-5">
        <LogoLink href="/" label={`${SITE_NAME} home`} />
        <div className="grid gap-1">
          <h1 className="text-[clamp(1.8rem,3vw,2.4rem)] leading-tight tracking-[-0.02em]">{title}</h1>
          <p className="text-sm text-muted">Last updated {updated}</p>
        </div>
      </header>
      <article className="legal grid gap-6 text-[15px] leading-relaxed text-ink-2 [&_h2]:mt-2 [&_h2]:text-lg [&_h2]:text-ink [&_li]:ml-5 [&_li]:list-disc [&_ul]:grid [&_ul]:gap-1.5 [&_a]:underline [&_a]:underline-offset-2">{children}</article>
      <footer className="grid gap-2 border-t border-rule pt-6 text-sm text-muted">
        <p>
          {LEGAL_NAME} · {LEGAL_ADDRESS}
          {CONTACT_EMAIL && (
            <>
              {" · "}
              <a className="underline underline-offset-2" href={`mailto:${CONTACT_EMAIL}`}>
                {CONTACT_EMAIL}
              </a>
            </>
          )}
        </p>
        <nav aria-label="Legal" className="flex flex-wrap gap-4">
          <Link href="/privacy">Privacy policy</Link>
          <Link href="/terms">Terms of service</Link>
          <Link href="/data-deletion">Data deletion</Link>
        </nav>
      </footer>
    </main>
  );
}

/** The contact line used inside the pages. */
export function Contact() {
  return CONTACT_EMAIL ? (
    <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
  ) : (
    <span>the contact address shown at the bottom of this page</span>
  );
}
