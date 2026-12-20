// npm run email:test -- you@example.com   sends one real email with the SMTP settings in .env
import { emailEnabled, sendMail } from "../src/lib/email.ts";
import { env } from "../src/config/env.ts";

const to = process.argv[2];
if (!to?.includes("@")) {
  console.error("Say where to send it: npm run email:test -- you@example.com");
  process.exit(1);
}
if (!emailEnabled()) {
  console.error("SMTP_HOST is empty in backend/.env, so email is off.");
  process.exit(1);
}
try {
  await sendMail({ to, subject: "Dakghor email works", text: ["This is a test. Password reset and invite emails will arrive like this."], button: { label: "Open Dakghor", url: env.FRONTEND_URL }, note: "Sent by npm run email:test." });
  console.log(`Sent to ${to}. If it isn't there in a minute, look in spam.`);
} catch (e) {
  console.error(`Could not send: ${(e as Error).message}`);
  process.exit(1);
}
