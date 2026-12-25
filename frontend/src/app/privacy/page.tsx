import type { Metadata } from "next";
import { Contact, LegalPage } from "@/features/legal/legal-page";
import { LEGAL_NAME, SITE_NAME } from "@/lib/config";

export const metadata: Metadata = { title: "Privacy policy", description: `How ${SITE_NAME} collects, uses and protects data.`, alternates: { canonical: "/privacy" } };

export default function Privacy() {
  return (
    <LegalPage title="Privacy policy" updated="25 December 2026">
      <p>
        {SITE_NAME} is software for online shops, run by {LEGAL_NAME} (&quot;we&quot;). Shops use it to answer customer messages and comments, take orders, post to
        their social media pages and run their business from one place. This policy explains what data we handle, why, and the choices you have.
      </p>

      <h2>Who this covers</h2>
      <ul>
        <li>
          <strong>Shop owners and staff</strong> who sign up and use the {SITE_NAME} panel.
        </li>
        <li>
          <strong>Customers of those shops</strong> who message or comment on a shop&apos;s Facebook Page, Instagram account or other connected channel. For their
          data, the shop is in charge and we process it on the shop&apos;s behalf.
        </li>
      </ul>

      <h2>What we collect</h2>
      <ul>
        <li>Account details: name, email address, password (stored only as a secure hash), shop name and settings.</li>
        <li>
          Data from connected platforms, only after a shop connects them: the Page or account name and ID, an access token, messages and comments sent to the
          Page or account, the sender&apos;s public name and profile picture, and posts the shop publishes.
        </li>
        <li>Business records the shop enters or receives: products, orders, delivery addresses and phone numbers, payments, expenses.</li>
        <li>Pictures, videos and voice recordings the shop uploads, and voice messages sent by its customers.</li>
        <li>Technical data: IP address, browser type and logs, used for security and to fix problems.</li>
      </ul>

      <h2>How we use it</h2>
      <ul>
        <li>To show a shop its messages, comments and orders in one inbox and let it reply.</li>
        <li>To publish posts the shop writes or schedules to the pages it chose.</li>
        <li>To suggest replies and captions with AI, when the shop turns this on.</li>
        <li>To send account emails such as password resets and staff invitations.</li>
        <li>To keep the service secure, prevent abuse and fix errors.</li>
      </ul>
      <p>
        We do <strong>not</strong> sell personal data, use it for advertising, or share it with data brokers. Data from Facebook and Instagram is used only to
        provide the features the shop uses, in line with the Meta Platform Terms.
      </p>

      <h2>Who we share it with</h2>
      <p>Only the services needed to run {SITE_NAME}, each bound to protect the data:</p>
      <ul>
        <li>Hosting and storage providers that run our servers, database and file storage.</li>
        <li>The platforms a shop connects (such as Meta for Facebook and Instagram), to send replies and posts the shop asks for.</li>
        <li>AI providers (such as Anthropic, and OpenAI or Deepgram for turning voice into text), only when the shop uses those features.</li>
        <li>Couriers, payment providers and email providers the shop connects, only for the orders, payments and emails involved.</li>
        <li>Authorities, when the law requires it.</li>
      </ul>

      <h2>How long we keep it</h2>
      <p>
        We keep a shop&apos;s data while its account is open. When a shop disconnects a channel, we delete that channel&apos;s access token at once and stop
        receiving its data. When a shop or person asks us to delete data, we delete it within 30 days, except records we must keep by law (for example sales
        records for tax), which are kept only as long as required.
      </p>

      <h2>Security</h2>
      <p>
        Connections use HTTPS. Access tokens and keys for connected services are encrypted. Passwords are hashed. Each shop can see only its own data, and shop
        owners decide what each staff member can see.
      </p>

      <h2>Your choices and rights</h2>
      <ul>
        <li>Shops can disconnect any channel at any time in Channels.</li>
        <li>
          Anyone can remove {SITE_NAME}&apos;s access from Facebook in <em>Settings → Apps and websites</em> (or Business Integrations).
        </li>
        <li>
          You can ask to see, correct or delete your data. Follow the steps on our <a href="/data-deletion">data deletion page</a> or write to <Contact />.
        </li>
        <li>Customers of a shop can also ask the shop directly, since the shop controls that data.</li>
      </ul>

      <h2>Children</h2>
      <p>{SITE_NAME} is for businesses and is not meant for children under 13.</p>

      <h2>Changes</h2>
      <p>If we change this policy, we will update the date above and, for important changes, tell shop owners by email or in the panel.</p>

      <h2>Contact</h2>
      <p>
        Questions about privacy: <Contact />.
      </p>
    </LegalPage>
  );
}
