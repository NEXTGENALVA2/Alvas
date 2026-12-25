import type { Metadata } from "next";
import type { ReactNode } from "react";
import { LogoLink } from "@/components/brand";
import { ButtonLink } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { DAY, FACTS, FEATURES, PLANS, QUESTIONS, STEPS } from "@/features/landing/content";
import { SessionLink } from "@/features/landing/session-link";
import { cn } from "@/lib/cn";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TAGLINE, SITE_URL } from "@/lib/config";

export const metadata: Metadata = {
  title: { absolute: `${SITE_NAME}: ${SITE_TAGLINE}` },
  description: SITE_DESCRIPTION,
  keywords: ["online shop software Bangladesh", "Facebook page automation", "AI chatbot Bangla", "order management", "courier booking", "POS software", "f-commerce", "website builder"],
  alternates: { canonical: "/" },
  openGraph: { title: `${SITE_NAME}: ${SITE_TAGLINE}`, description: SITE_DESCRIPTION, url: "/" },
};

/** What search engines read: who makes this, what it costs, and the answers to common questions. */
const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "Organization", "@id": `${SITE_URL}/#org`, name: SITE_NAME, url: SITE_URL, logo: `${SITE_URL}/icon.svg` },
    { "@type": "WebSite", "@id": `${SITE_URL}/#site`, name: SITE_NAME, url: SITE_URL, publisher: { "@id": `${SITE_URL}/#org` }, inLanguage: ["en", "bn"] },
    {
      "@type": "SoftwareApplication",
      name: SITE_NAME,
      url: SITE_URL,
      description: SITE_DESCRIPTION,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      featureList: FEATURES.map((f) => f.title),
      offers: PLANS.map((p) => ({ "@type": "Offer", name: p.name, price: p.taka, priceCurrency: "BDT" })),
    },
    { "@type": "FAQPage", mainEntity: QUESTIONS.map(([name, text]) => ({ "@type": "Question", name, acceptedAnswer: { "@type": "Answer", text } })) },
  ],
};

const wrap = "mx-auto w-full max-w-[1160px] px-5";

export default function LandingPage() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, "\\u003c") }} />
      <header className="sticky top-0 z-20 border-b border-rule bg-paper/90 backdrop-blur-md">
        <div className={cn(wrap, "flex h-16 items-center gap-6")}>
          <LogoLink href="/" label="Dakghor home" />
          <nav aria-label="This page" className="ml-auto hidden items-center gap-6 text-sm text-ink-2 md:flex [&_a]:no-underline [&_a:hover]:text-ink">
            <a href="#features">Features</a>
            <a href="#how">How it works</a>
            <a href="#pricing">Pricing</a>
            <a href="#questions">Questions</a>
          </nav>
          <div className="max-md:ml-auto">
            <SessionLink />
          </div>
        </div>
      </header>

      <main>
        <section className={cn(wrap, "grid items-center gap-12 py-14 lg:grid-cols-[1.05fr_1fr] lg:gap-14 lg:py-24")}>
          <div className="grid justify-items-start gap-5">
            <Eyebrow>For online shops in Bangladesh and beyond</Eyebrow>
            <h1 className="text-[clamp(2.2rem,4.6vw,3.6rem)] leading-[1.05] tracking-[-0.035em]">Every message, order and delivery, in one place.</h1>
            <p className="max-w-[34em] text-lg leading-normal text-ink-2">Dakghor answers your Facebook, Instagram, WhatsApp and Telegram customers with AI, in Bangla and English, day and night. It turns chats into orders, books the courier and tracks the money.</p>
            <p lang="bn" className="text-lg text-ink-2">
              ইনবক্সে আর কোনো মেসেজ মিস হবে না।
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <ButtonLink href="/signup" size="lg">
                Start free for 14 days
              </ButtonLink>
              <ButtonLink href="#how" size="lg" variant="quiet">
                See how it works
              </ButtonLink>
            </div>
            <p className="text-sm text-muted">No card needed.</p>
          </div>
          <ExampleChat />
        </section>

        <section aria-label="In numbers" className="bg-board py-12 text-board-type">
          <dl className={cn(wrap, "grid grid-cols-2 gap-8 text-center lg:grid-cols-4")}>
            {FACTS.map(([n, text]) => (
              <div key={text} className="flex flex-col-reverse gap-1">
                <dt className="text-sm opacity-75">{text}</dt>
                <dd className="text-4xl font-semibold tracking-[-0.03em]">{n}</dd>
              </div>
            ))}
          </dl>
        </section>

        <Band id="features" eyebrow="What you get" title="Stop jumping between ten apps" intro="Inbox, orders, delivery, shop counter, website and ads, all connected. A chat becomes an order, the order books a courier, and the customer gets the tracking link on their own.">
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <li key={f.title} className="grid content-start gap-2 rounded-panel bg-cotton p-6 shadow-stock">
                <span className="mb-1 grid size-10 place-items-center rounded-card bg-accent/18 text-accent-2">
                  <Icon name={f.icon} size={20} />
                </span>
                <h3 className="text-base">{f.title}</h3>
                <p className="text-sm text-ink-2">{f.text}</p>
              </li>
            ))}
          </ul>
        </Band>

        <Band id="how" tinted eyebrow="How it works" title="Ready in three steps">
          <ol className="grid gap-8 md:grid-cols-3">
            {STEPS.map(([title, text], i) => (
              <li key={title} className="grid content-start gap-2">
                <span aria-hidden="true" className="mb-1 grid size-10 place-items-center rounded-full bg-board font-semibold text-board-type">
                  {i + 1}
                </span>
                <h3 className="text-lg">{title}</h3>
                <p className="text-ink-2">{text}</p>
              </li>
            ))}
          </ol>
        </Band>

        <Band eyebrow="An example day" title="What it does while you sell">
          <ol className="mx-auto grid max-w-3xl">
            {DAY.map(([at, text]) => (
              <li key={at} className="grid gap-x-8 gap-y-1 border-t border-rule py-5 sm:grid-cols-[6rem_minmax(0,1fr)]">
                <span className="fig text-sm text-accent-2">{at}</span>
                <p>{text}</p>
              </li>
            ))}
          </ol>
        </Band>

        <Band id="pricing" tinted eyebrow="Pricing" title="Simple monthly plans" intro="Change or cancel any time.">
          <ul className="grid items-stretch gap-4 lg:grid-cols-3">
            {PLANS.map((p) => (
              <li key={p.name} className={cn("flex flex-col gap-4 rounded-panel bg-cotton p-7 shadow-stock", p.main && "outline-2 outline-accent-2")}>
                <div>
                  <h3 className="text-lg">{p.name}</h3>
                  <p className="text-sm text-muted">{p.for}</p>
                </div>
                <p className="text-4xl font-semibold tracking-[-0.03em]">
                  ৳{p.taka.toLocaleString("en-IN")}
                  <span className="text-base font-normal tracking-normal text-muted"> / month</span>
                </p>
                <ul className="grid flex-1 content-start gap-2 text-sm">
                  {p.points.map((x) => (
                    <li key={x} className="flex gap-2">
                      <Icon name="i-check" size={16} className="mt-0.5 text-success" />
                      {x}
                    </li>
                  ))}
                </ul>
                <ButtonLink href="/signup" variant={p.main ? "ink" : "quiet"}>
                  {p.action}
                </ButtonLink>
              </li>
            ))}
          </ul>
        </Band>

        <Band id="questions" eyebrow="Questions" title="Good to know">
          <div className="mx-auto grid max-w-3xl gap-2">
            {QUESTIONS.map(([q, a]) => (
              <details key={q} className="group rounded-card bg-cotton px-5 shadow-edge">
                <summary className="flex min-h-14 items-center justify-between gap-4 font-medium">
                  {q}
                  <Icon name="i-down" size={16} className="text-muted transition-transform group-open:rotate-180" />
                </summary>
                <p className="pb-4 text-ink-2">{a}</p>
              </details>
            ))}
          </div>
        </Band>

        <section className="bg-board py-20 text-center text-board-type">
          <div className={cn(wrap, "grid justify-items-center gap-5")}>
            <h2 className="text-[clamp(1.7rem,3vw,2.4rem)] leading-tight">Answer every customer, starting today</h2>
            <p className="opacity-75">14 days free. No card needed.</p>
            <ButtonLink href="/signup" size="lg" variant="quiet">
              Create your free account
            </ButtonLink>
          </div>
        </section>
      </main>

      <footer className="border-t border-rule py-7 text-sm text-muted">
        <div className={cn(wrap, "flex flex-wrap justify-between gap-3")}>
          <span>© 2026 {SITE_NAME}</span>
          <nav aria-label="Footer" className="flex flex-wrap gap-5">
            <a href="#pricing">Pricing</a>
            <a href="#questions">Questions</a>
            <a href="/login">Log in</a>
            <a href="/privacy">Privacy</a>
            <a href="/terms">Terms</a>
          </nav>
        </div>
      </footer>
    </>
  );
}

const Eyebrow = ({ children }: { children: ReactNode }) => <p className="text-xs font-semibold tracking-[0.06em] text-accent-2 uppercase">{children}</p>;

function Band({ id, eyebrow, title, intro, tinted, children }: { id?: string; eyebrow: string; title: string; intro?: string; tinted?: boolean; children: ReactNode }) {
  return (
    <section id={id} className={cn("py-16 lg:py-20", tinted && "bg-paper-2")}>
      <div className={wrap}>
        <div className="mx-auto mb-10 grid max-w-2xl justify-items-center gap-3 text-center">
          <Eyebrow>{eyebrow}</Eyebrow>
          <h2 className="text-[clamp(1.7rem,3vw,2.4rem)] leading-tight tracking-[-0.03em]">{title}</h2>
          {intro && <p className="text-lg leading-normal text-ink-2">{intro}</p>}
        </div>
        {children}
      </div>
    </section>
  );
}

function ExampleChat() {
  const bubble = "max-w-[82%] rounded-bubble px-4 py-2.5 text-sm";
  const small = "mt-1 block font-sans text-2xs opacity-65";
  return (
    <figure aria-label="Example chat" className="grid gap-3 rounded-[16px] bg-cotton p-5 shadow-lift">
      <div lang="bn" className={cn(bubble, "bg-paper-2")}>
        ভাই, এই চার্জারটার দাম কত? ঢাকার বাইরে ডেলিভারি হবে?
        <small className={small}>Messenger · 11:42 pm</small>
      </div>
      <div lang="bn" className={cn(bubble, "ml-auto bg-board text-board-type")}>
        জি, দাম ১,৪৫০ টাকা। সারা দেশে ডেলিভারি হয়, ঢাকার বাইরে ২-৩ দিন। অর্ডার করতে নাম, ফোন আর ঠিকানা দিন 😊
        <small className={small}>Answered by AI</small>
      </div>
      <div lang="bn" className={cn(bubble, "bg-paper-2")}>
        রাকিব, 017XXXXXXXX, মিরপুর ১০
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-dashed border-rule-2 px-4 py-3 text-sm">
        <span>
          <strong className="font-semibold">Order #1042</strong> · GaN charger 65W · ৳1,450
        </span>
        <span className="rounded-full bg-success/14 px-2.5 py-0.5 text-xs font-medium text-success">Courier booked</span>
      </div>
      <figcaption className="text-xs text-muted">An example, not a real customer.</figcaption>
    </figure>
  );
}
