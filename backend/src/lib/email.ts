import nodemailer from "nodemailer";
import { env } from "../config/env.ts";

/** Email goes through any SMTP account (Gmail, Brevo, Amazon SES, your own host). Without SMTP_HOST nothing is sent. */
export const emailEnabled = () => Boolean(env.SMTP_HOST);

type Transport = { sendMail(m: { from: string; to: string; subject: string; text: string; html: string }): Promise<unknown> };
let transport: Transport | null = null;
/** For tests: collect emails instead of sending them. */
export const useTransport = (t: Transport | null) => {
  transport = t;
};
const getTransport = () =>
  (transport ??= nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465, // 587 and 25 start plain and switch to TLS
    requireTLS: env.NODE_ENV === "production" && env.SMTP_PORT !== 465,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  }));

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** Shop names end up in subjects, which must stay on one line. */
const line = (s: string) => s.replace(/\s+/g, " ").trim();

export interface Mail {
  to: string;
  subject: string;
  /** Short paragraphs, shown above the button. */
  text: string[];
  button: { label: string; url: string };
  /** Small print under the button. */
  note: string;
}

export function renderMail(m: Mail) {
  const p = (s: string, style = "") => `<p style="margin:0 0 16px;${style}">${esc(s)}</p>`;
  return {
    subject: line(m.subject),
    text: [...m.text, `${m.button.label}: ${m.button.url}`, m.note].join("\n\n"),
    html: `<!doctype html><html><body style="margin:0;padding:24px;background:#f7f4f1;font:16px/1.5 Arial,sans-serif;color:#1f1a17">
<div style="max-width:480px;margin:0 auto;padding:28px;background:#fff;border-radius:10px">
<p style="margin:0 0 20px;font-size:18px;font-weight:bold">Dakghor</p>
${m.text.map((s) => p(s)).join("\n")}
<p style="margin:24px 0"><a href="${esc(m.button.url)}" style="display:inline-block;padding:12px 20px;background:#1f1a17;color:#fff;text-decoration:none;border-radius:8px">${esc(m.button.label)}</a></p>
${p(m.note, "font-size:13px;color:#6b625c")}
</div></body></html>`,
  };
}

export async function sendMail(m: Mail) {
  await getTransport().sendMail({ from: env.MAIL_FROM || env.SMTP_USER || "", to: m.to, ...renderMail(m) });
}

const page = (path: string) => `${env.FRONTEND_URL.replace(/\/$/, "")}${path}`;
export const resetUrl = (token: string) => page(`/reset-password?token=${token}`);
export const inviteUrl = (token: string) => page(`/invite?token=${token}`);

export const resetMail = (to: string, name: string, token: string): Mail => ({
  to,
  subject: "Set a new Dakghor password",
  text: [`Hello ${line(name)},`, "Someone asked to reset the password of your Dakghor account. Use this button to choose a new one."],
  button: { label: "Set a new password", url: resetUrl(token) },
  note: "The link works for 30 minutes and only once. If you didn't ask for this, ignore this email; your password stays the same.",
});

export const inviteMail = (to: string, shop: string, from: string, token: string): Mail => ({
  to,
  subject: `Join ${shop} on Dakghor`,
  text: [`${line(from)} invited you to work in ${line(shop)} on Dakghor.`, `Sign up with this email address (${to}) and choose your own password.`],
  button: { label: "Accept the invite", url: inviteUrl(token) },
  note: "The link works for 7 days. If you don't know this shop, ignore this email.",
});
