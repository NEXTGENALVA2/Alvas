/**
 * Automatic order confirmation calls.
 *
 * A new order (from chat, the website or an import) gets a phone call that reads out the order in Bangla
 * and asks the customer to press a key: 1 to confirm, 2 to cancel, 3 to talk to someone. The keypress changes
 * the order status and is written on the order's timeline. No answer: it tries again later, up to the set
 * number of tries, then puts the order on the follow-up list.
 *
 * With Twilio the call is real (text-to-speech with <Gather>). With the Demo line nothing is dialled: the call
 * shows in Calls and anyone on the team can press the keys as if they were the customer.
 *
 * Due calls are found by a sweep every minute (runDueAutoCalls), so nothing is lost if the server restarts.
 */
import { prisma } from "../lib/prisma.ts";
import { env } from "../config/env.ts";
import { badRequest, notFound } from "../lib/errors.ts";
import { emitToWorkspace } from "../lib/realtime.ts";
import { notify } from "../lib/notify.ts";
import { formatMoney, toBanglaDigits } from "../lib/money.ts";
import { credsOf, defaultIntegration } from "./integrations.ts";
import { serializeCall, updateCallStatus } from "./calls.ts";
import { setOrderStatus } from "./orders.ts";
import { getSettings, type Settings } from "./settings.ts";
import type { Call, Order } from "../generated/prisma/client.ts";
import type { CallStatus } from "../generated/prisma/enums.ts";

const xml = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);
const base = () => env.PUBLIC_URL.replace(/\/$/, "");
const FINAL: CallStatus[] = ["COMPLETED", "MISSED", "BUSY", "NO_ANSWER", "FAILED"];
const CALLABLE = ["UNPROCESSED", "PENDING", "ON_HOLD"];

/** Voices that speak each language well on Twilio. */
const VOICE: Record<string, string> = { "bn-IN": "Google.bn-IN-Standard-A", "en-IN": "Polly.Raveena", "en-US": "Polly.Joanna", "hi-IN": "Polly.Aditi" };

const LINES: Record<string, { thanks: string; cancelled: string; agent: string; noInput: string; again: string }> = {
  bn: {
    thanks: "ধন্যবাদ। আপনার অর্ডার কনফার্ম হয়েছে। খুব শীঘ্রই পাঠানো হবে।",
    cancelled: "আপনার অর্ডার বাতিল করা হয়েছে। ধন্যবাদ।",
    agent: "একটু অপেক্ষা করুন, আমাদের একজন প্রতিনিধির সাথে যুক্ত করছি।",
    noInput: "আমরা আপনার উত্তর পাইনি। আমরা পরে আবার কল করব। ধন্যবাদ।",
    again: "দুঃখিত, আবার চেষ্টা করুন।",
  },
  en: {
    thanks: "Thank you. Your order is confirmed and will be sent soon.",
    cancelled: "Your order has been cancelled. Thank you.",
    agent: "Please hold while we connect you to our team.",
    noInput: "We did not get your answer. We will call again later. Thank you.",
    again: "Sorry, please try again.",
  },
};
const lines = (lang: string) => (lang.startsWith("bn") ? LINES.bn : LINES.en);

export function scriptFor(s: Settings["autoCall"], order: Pick<Order, "number" | "customerName" | "totalPaisa">, items: string, shop: string, currency: string) {
  const bn = s.language.startsWith("bn");
  const total = currency === "BDT" ? (bn ? `${toBanglaDigits(String(Math.round(order.totalPaisa / 100)))} টাকা` : `${Math.round(order.totalPaisa / 100)} taka`) : formatMoney(order.totalPaisa, currency);
  const first = order.customerName.split(/\s+/)[0] ?? "";
  return s.script
    .replace(/\{name\}/g, first)
    .replace(/\{shop\}/g, shop)
    .replace(/\{order\}/g, bn ? toBanglaDigits(String(order.number)) : String(order.number))
    .replace(/\{total\}/g, total)
    .replace(/\{items\}/g, items);
}

async function twilioRest(creds: Record<string, string>, path: string, form: Record<string, string | string[]>) {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(form)) for (const x of Array.isArray(v) ? v : [v]) body.append(k, x);
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(creds.accountSid)}/${path}`, {
    method: "POST",
    headers: { authorization: `Basic ${Buffer.from(`${creds.accountSid}:${creds.authToken}`).toString("base64")}`, "content-type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(15_000),
  });
  const out = (await res.json().catch(() => ({}))) as any;
  if (!res.ok) throw badRequest(`Twilio: ${out.message ?? res.status}`);
  return out;
}

/** Place one confirmation call for an order now. */
export async function placeConfirmCall(workspaceId: string, orderId: string, opts: { actorId?: string | null; attempt?: number } = {}) {
  const order = await prisma.order.findFirst({ where: { id: orderId, workspaceId, deletedAt: null }, include: { items: true, workspace: true } });
  if (!order) throw notFound("Order");
  if (!order.phone) throw badRequest("This order has no phone number");
  if (!CALLABLE.includes(order.status)) throw badRequest(`Order ${order.number} is already ${order.status.toLowerCase().replace("_", " ")}`);
  const line = await defaultIntegration(workspaceId, "TELEPHONY");
  if (!line) throw badRequest("Connect a phone line first: Couriers and payments, Calling. The Demo line works for trying it.");
  if (!["twilio", "demo"].includes(line.provider)) throw badRequest("Automatic calls need Twilio or the Demo line");
  const busy = await prisma.call.findFirst({ where: { workspaceId, orderId, auto: true, status: { in: ["RINGING", "IN_PROGRESS"] } } });
  if (busy) throw badRequest("A confirmation call for this order is already ringing");
  const attempt = opts.attempt ?? (await prisma.call.count({ where: { workspaceId, orderId, auto: true } })) + 1;
  const creds = credsOf(line);
  const call = await prisma.call.create({
    data: { workspaceId, integrationId: line.id, provider: line.provider, direction: "OUT", status: "RINGING", fromNumber: creds.callerId || creds.number || "Shop line", toNumber: order.phone, contactId: order.contactId, agentId: opts.actorId ?? null, purpose: "confirm_order", orderId: order.id, auto: true, attempt },
    include: { contact: true },
  });
  if (line.provider === "twilio") {
    try {
      const hook = `${base()}/api/v1/webhooks/voice/${line.id}/auto/${call.id}`;
      const res = await twilioRest(creds, "Calls.json", {
        To: order.phone,
        From: creds.callerId,
        Url: `${hook}/start`,
        StatusCallback: `${hook}/status`,
        StatusCallbackEvent: ["initiated", "ringing", "answered", "completed"],
        MachineDetection: "Enable",
        Timeout: "30",
      });
      await prisma.call.update({ where: { id: call.id }, data: { externalId: res.sid } });
    } catch (err) {
      await updateCallStatus(call.id, "FAILED");
      throw err;
    }
  }
  await prisma.orderEvent.create({ data: { orderId: order.id, status: order.status, note: `Confirmation call ${attempt > 1 ? `(try ${attempt}) ` : ""}to ${order.phone}${line.provider === "demo" ? " (demo line)" : ""}`, actorType: opts.actorId ? "HUMAN" : "SYSTEM", actorId: opts.actorId ?? null } });
  emitToWorkspace(workspaceId, "call.updated", serializeCall(call));
  return call;
}

/** TwiML when the customer picks up: read the order and wait for a key, twice, then say goodbye. */
export async function startTwiml(callId: string) {
  const call = await prisma.call.findUnique({ where: { id: callId } });
  if (!call?.orderId) return `<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>`;
  const order = await prisma.order.findUniqueOrThrow({ where: { id: call.orderId }, include: { items: true, workspace: true } });
  const s = (await getSettings(call.workspaceId)).autoCall;
  const items = order.items.map((i) => `${i.quantity} ${i.name}`).join(", ");
  const say = scriptFor(s, order, items, order.workspace.name, order.workspace.currency);
  const voice = VOICE[s.language] ? ` voice="${VOICE[s.language]}"` : "";
  const sayTag = (t: string) => `<Say language="${s.language}"${voice}>${xml(t)}</Say>`;
  const action = `${base()}/api/v1/webhooks/voice/${call.integrationId}/auto/${call.id}/gather`;
  const gather = `<Gather input="dtmf" numDigits="1" timeout="8" action="${xml(action)}" method="POST">${sayTag(say)}</Gather>`;
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Pause length="1"/>${gather}${gather}${sayTag(lines(s.language).noInput)}<Hangup/></Response>`;
}

/** The customer pressed a key (on a real call or the demo keypad). Returns TwiML for real calls. */
export async function handleDigit(callId: string, digit: string, by: { userId?: string | null } = {}) {
  const call = await prisma.call.findUnique({ where: { id: callId } });
  if (!call || !call.orderId) throw notFound("Call");
  const s = (await getSettings(call.workspaceId)).autoCall;
  const L = lines(s.language);
  const voice = VOICE[s.language] ? ` voice="${VOICE[s.language]}"` : "";
  const sayTag = (t: string) => `<Say language="${s.language}"${voice}>${xml(t)}</Say>`;
  const order = await prisma.order.findUniqueOrThrow({ where: { id: call.orderId } });
  const demo = call.provider === "demo" ? " (demo keypad)" : "";
  let outcome: string;
  let twiml: string;
  if (digit === s.confirmKey) {
    outcome = "Confirmed by keypress";
    if (CALLABLE.includes(order.status)) await setOrderStatus(call.workspaceId, order.id, "CONFIRMED", { type: "SYSTEM", id: by.userId ?? null }, `Customer pressed ${digit} on the confirmation call${demo}`);
    twiml = `${sayTag(L.thanks)}<Hangup/>`;
  } else if (digit === s.cancelKey) {
    outcome = "Cancelled by keypress";
    if (CALLABLE.includes(order.status)) await setOrderStatus(call.workspaceId, order.id, "CANCELLED", { type: "SYSTEM", id: by.userId ?? null }, `Customer pressed ${digit} on the confirmation call to cancel${demo}`);
    twiml = `${sayTag(L.cancelled)}<Hangup/>`;
  } else if (s.agentKey && digit === s.agentKey) {
    outcome = "Asked to talk to someone";
    await prisma.order.update({ where: { id: order.id }, data: { followUpAt: new Date(), events: { create: { status: order.status, note: `Customer pressed ${digit} to talk to someone${demo}`, actorType: "SYSTEM" } } } });
    await notify(call.workspaceId, { type: "call", title: `Order #${order.number}: customer wants to talk`, body: `${order.customerName}, ${order.phone}`, link: `/orders/${order.number}` });
    twiml = s.agentNumber ? `${sayTag(L.agent)}<Dial timeout="25">${xml(s.agentNumber)}</Dial>` : `${sayTag(L.noInput)}<Hangup/>`;
  } else {
    const action = `${base()}/api/v1/webhooks/voice/${call.integrationId}/auto/${call.id}/gather`;
    return { outcome: null, twiml: `<?xml version="1.0" encoding="UTF-8"?><Response>${sayTag(L.again)}<Redirect method="POST">${xml(action.replace(/\/gather$/, "/start"))}</Redirect></Response>` };
  }
  await prisma.call.update({ where: { id: call.id }, data: { digits: digit, outcome } });
  // The demo line has no carrier to report the hang-up.
  if (call.provider === "demo") {
    if (call.status === "RINGING") await updateCallStatus(call.id, "IN_PROGRESS");
    await updateCallStatus(call.id, "COMPLETED", { durationSec: 20 });
  }
  const fresh = await prisma.call.findUniqueOrThrow({ where: { id: call.id }, include: { contact: true } });
  emitToWorkspace(call.workspaceId, "call.updated", serializeCall(fresh));
  return { outcome, twiml: `<?xml version="1.0" encoding="UTF-8"?><Response>${twiml}</Response>` };
}

/** A carrier status callback for an automatic call. */
export async function autoCallStatus(callId: string, status: CallStatus, durationSec?: number, answeredBy?: string) {
  const call = await prisma.call.findUnique({ where: { id: callId } });
  if (!call) return;
  // An answering machine picked up: treat it as not answered so it is tried again.
  const st = answeredBy && /machine|fax/.test(answeredBy) && FINAL.includes(status) ? "NO_ANSWER" : status;
  await updateCallStatus(call.id, st, { durationSec });
}

function inHours(s: Settings["autoCall"], timeZone: string) {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone }).format(new Date()));
  return hour >= s.fromHour && hour < s.toHour;
}

/** Every minute: call new orders that are due, retry unanswered ones, give up after the last try. */
export async function runDueAutoCalls() {
  const workspaces = await prisma.workspace.findMany({ select: { id: true, settings: true, timezone: true } });
  for (const w of workspaces) {
    const auto = ((w.settings as any)?.autoCall ?? {}) as Partial<Settings["autoCall"]>;
    if (!auto.enabled) continue;
    try {
      const s = (await getSettings(w.id)).autoCall;
      // Demo calls nobody answered within two minutes count as not answered.
      const stale = await prisma.call.findMany({ where: { workspaceId: w.id, auto: true, provider: "demo", status: "RINGING", startedAt: { lt: new Date(Date.now() - 2 * 60_000) } } });
      for (const c of stale) await updateCallStatus(c.id, "NO_ANSWER");
      if (!inHours(s, w.timezone)) continue;
      const orders = await prisma.order.findMany({
        where: {
          workspaceId: w.id,
          deletedAt: null,
          status: { in: s.statuses },
          source: { in: s.sources },
          totalPaisa: { gte: s.minTotalPaisa },
          phone: { not: null },
          createdAt: { lte: new Date(Date.now() - s.delayMinutes * 60_000), gte: new Date(Date.now() - 48 * 3600_000) },
        },
        select: { id: true, number: true, customerName: true, phone: true, status: true },
        take: 50,
      });
      for (const o of orders) {
        const calls = await prisma.call.findMany({ where: { orderId: o.id, auto: true }, orderBy: { startedAt: "desc" } });
        const last: Call | undefined = calls[0];
        if (last && !FINAL.includes(last.status)) continue; // still ringing
        if (last?.digits) continue; // answered with a key
        if (calls.length >= s.maxAttempts) {
          // Last try done, nobody answered: once, put it on the follow-up list.
          if (last && !last.outcome) {
            await prisma.call.update({ where: { id: last.id }, data: { outcome: "No answer after all tries" } });
            await prisma.order.update({ where: { id: o.id }, data: { followUpAt: new Date(), events: { create: { status: o.status, note: `No answer on ${calls.length} confirmation call${calls.length > 1 ? "s" : ""}. Call the customer yourself.`, actorType: "SYSTEM" } } } });
            await notify(w.id, { type: "call", title: `Order #${o.number}: confirmation calls not answered`, body: `${o.customerName}, ${o.phone}`, link: `/orders/${o.number}` });
          }
          continue;
        }
        if (last && last.endedAt && Date.now() - last.endedAt.getTime() < s.retryMinutes * 60_000) continue;
        await placeConfirmCall(w.id, o.id, { attempt: calls.length + 1 }).catch((err) => console.warn(`[autocall] order ${o.number}: ${err?.message ?? err}`));
      }
    } catch (err: any) {
      console.warn("[autocall]", err?.message ?? err);
    }
  }
}
