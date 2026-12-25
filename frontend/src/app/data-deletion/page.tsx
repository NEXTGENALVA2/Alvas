import type { Metadata } from "next";
import { Contact, LegalPage } from "@/features/legal/legal-page";
import { SITE_NAME } from "@/lib/config";

export const metadata: Metadata = { title: "Data deletion", description: `How to delete your data from ${SITE_NAME}.`, alternates: { canonical: "/data-deletion" } };

export default function DataDeletion() {
  return (
    <LegalPage title="Delete your data" updated="25 December 2026">
      <p>You can remove {SITE_NAME}&apos;s access to your Facebook or Instagram data, and ask us to delete the data we hold, at any time.</p>

      <h2>1. Remove access from Facebook</h2>
      <ul>
        <li>On Facebook, open Settings and privacy → Settings → Apps and websites (for Pages: Business integrations).</li>
        <li>Find {SITE_NAME} and choose Remove.</li>
      </ul>
      <p>This stops {SITE_NAME} from receiving any new data from your account or Page.</p>

      <h2>2. Disconnect in the {SITE_NAME} panel (shop owners)</h2>
      <ul>
        <li>Sign in, open Channels, and choose Disconnect next to the Page or account.</li>
        <li>The saved access token is deleted straight away and no new messages, comments or posts are received.</li>
      </ul>

      <h2>3. Ask us to delete your data</h2>
      <p>
        Email <Contact /> with the subject &quot;Delete my data&quot; and include:
      </p>
      <ul>
        <li>Your name, and the email you signed up with (shop owners), or</li>
        <li>The name of the Facebook Page or Instagram account you messaged, and your name as shown there (customers).</li>
      </ul>
      <p>
        We confirm your request within 3 working days and delete the data within 30 days: messages, comments, profile names and pictures, and, for shop owners,
        the whole account. Records we must keep by law (such as sales records for tax) are kept only for as long as the law requires. We will tell you when the
        deletion is done.
      </p>
    </LegalPage>
  );
}
