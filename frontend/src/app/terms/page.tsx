import type { Metadata } from "next";
import { Contact, LegalPage } from "@/features/legal/legal-page";
import { LEGAL_NAME, SITE_NAME } from "@/lib/config";

export const metadata: Metadata = { title: "Terms of service", description: `The terms for using ${SITE_NAME}.`, alternates: { canonical: "/terms" } };

export default function Terms() {
  return (
    <LegalPage title="Terms of service" updated="25 December 2026">
      <p>
        These terms are an agreement between you (the shop or person using {SITE_NAME}) and {LEGAL_NAME} (&quot;we&quot;). By creating an account or using{" "}
        {SITE_NAME}, you agree to them.
      </p>

      <h2>The service</h2>
      <p>
        {SITE_NAME} helps online shops manage customer messages and comments, orders, posts to social media, a point of sale, a website and related tools. Some
        features depend on other platforms (such as Facebook, Instagram, couriers and payment providers) and work only while those platforms allow it.
      </p>

      <h2>Your account</h2>
      <ul>
        <li>Give true information and keep your password safe. You are responsible for what happens under your account and your staff&apos;s logins.</li>
        <li>Only connect Pages and accounts you are allowed to manage.</li>
      </ul>

      <h2>Acceptable use</h2>
      <p>You agree not to use {SITE_NAME} to:</p>
      <ul>
        <li>send spam or messages people did not ask for, or break the rules of Facebook, Instagram or any connected platform;</li>
        <li>sell illegal or banned goods, mislead customers, or infringe others&apos; rights;</li>
        <li>try to break into, overload or copy the service.</li>
      </ul>

      <h2>Your data</h2>
      <p>
        Your shop&apos;s data stays yours. You give us permission to process it only to run the service for you, as described in our{" "}
        <a href="/privacy">privacy policy</a>. You are responsible for having the right to the data you upload and for treating your customers&apos; data
        lawfully.
      </p>

      <h2>AI features</h2>
      <p>AI can make mistakes. Check AI-written replies, captions and prices before you rely on them; you are responsible for what is sent from your shop.</p>

      <h2>Plans and payment</h2>
      <p>
        Paid plans and credits are charged as shown in the panel when you buy them. Unless the law says otherwise, payments for periods already started are not
        refunded.
      </p>

      <h2>Availability and liability</h2>
      <p>
        We work to keep {SITE_NAME} running and your data safe, but the service is provided &quot;as is&quot; and may sometimes be unavailable. To the extent the
        law allows, we are not liable for indirect losses such as lost profits or lost sales, and our total liability is limited to what you paid us in the 3
        months before the claim.
      </p>

      <h2>Ending</h2>
      <p>
        You can stop using {SITE_NAME} and ask us to delete your account at any time (see the <a href="/data-deletion">data deletion page</a>). We may suspend
        accounts that break these terms.
      </p>

      <h2>Changes and law</h2>
      <p>
        We may update these terms; important changes will be announced in the panel or by email. These terms are governed by the laws of Bangladesh.
      </p>

      <h2>Contact</h2>
      <p>
        <Contact />
      </p>
    </LegalPage>
  );
}
