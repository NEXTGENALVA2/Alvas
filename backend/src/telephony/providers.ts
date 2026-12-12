import { createHmac } from "node:crypto";
import { safeEqual } from "../lib/crypto.ts";
import { unauthorized } from "../lib/errors.ts";
import type { CallStatus } from "../generated/prisma/enums.ts";
import type { TelephonyProvider, VoiceWebhook } from "./types.ts";

const xml = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);
const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");

/** Twilio Access Token (JWT, HS256) with a Voice grant, built by hand so we need no SDK. */
function twilioAccessToken(c: Record<string, string>, identity: string, ttl: number) {
  const now = Math.floor(Date.now() / 1000);
  const header = { typ: "JWT", alg: "HS256", cty: "twilio-fpa;v=1" };
  const payload = {
    jti: `${c.apiKeySid}-${now}`,
    iss: c.apiKeySid,
    sub: c.accountSid,
    iat: now,
    nbf: now,
    exp: now + ttl,
    grants: { identity, voice: { incoming: { allow: true }, outgoing: { application_sid: c.twimlAppSid } } },
  };
  const body = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  return `${body}.${b64url(createHmac("sha256", c.apiKeySecret).update(body).digest())}`;
}

const TWILIO_STATUS: Record<string, CallStatus> = {
  queued: "RINGING",
  ringing: "RINGING",
  "in-progress": "IN_PROGRESS",
  answered: "IN_PROGRESS",
  completed: "COMPLETED",
  busy: "BUSY",
  "no-answer": "NO_ANSWER",
  failed: "FAILED",
  canceled: "MISSED",
};

/**
 * Twilio Programmable Voice. The shop buys a number in Twilio, creates an API key and a TwiML App
 * whose Voice URL is our /outgoing webhook, and points the number's "A call comes in" to /incoming.
 * Agents' browsers register with the Voice JS SDK using the token from clientToken().
 */
export const twilio: TelephonyProvider = {
  key: "twilio",
  name: "Twilio Voice",
  countries: ["*"],
  softphone: "twilio",
  docsUrl: "https://www.twilio.com/docs/voice/sdks/javascript",
  credentials: [
    { key: "accountSid", label: "Account SID", secret: false, required: true },
    { key: "authToken", label: "Auth token", secret: true, required: true, help: "Used to check that webhooks really come from Twilio." },
    { key: "apiKeySid", label: "API key SID", secret: false, required: true },
    { key: "apiKeySecret", label: "API key secret", secret: true, required: true },
    { key: "twimlAppSid", label: "TwiML App SID", secret: false, required: true, help: "Set the app's Voice URL to the outgoing webhook shown after you connect." },
    { key: "callerId", label: "Your Twilio number", secret: false, required: true, help: "E.164, e.g. +8809610000000" },
    { key: "record", label: "Record calls", secret: false, required: false, options: ["yes", "no"] },
  ],

  async clientToken(c, identity) {
    return { token: twilioAccessToken(c, identity, 3600), sdkUrl: "https://unpkg.com/@twilio/voice-sdk@2/dist/twilio.min.js", ttlSeconds: 3600 };
  },

  verifyWebhook(c, req) {
    // X-Twilio-Signature = base64(HMAC-SHA1(authToken, url + each POST param name and value, sorted by name)).
    const sig = String(req.headers["x-twilio-signature"] ?? "");
    const data = req.url + Object.keys(req.params).sort().map((k) => k + req.params[k]).join("");
    const expected = createHmac("sha1", c.authToken).update(data).digest("base64");
    if (!sig || !safeEqual(sig, expected)) throw unauthorized("Bad Twilio signature");
  },

  answerIncoming(c, ctx) {
    const record = ctx.record ? ` record="record-from-answer-dual" recordingStatusCallback="${xml(ctx.statusUrl)}"` : "";
    const clients = ctx.identities.map((id) => `<Client statusCallbackEvent="answered completed" statusCallback="${xml(ctx.statusUrl)}">${xml(id)}</Client>`).join("");
    const greeting = ctx.greeting ? `<Say>${xml(ctx.greeting)}</Say>` : "";
    return { contentType: "text/xml", body: `<?xml version="1.0" encoding="UTF-8"?><Response>${greeting}<Dial timeout="25" action="${xml(ctx.dialDoneUrl)}"${record}>${clients}</Dial></Response>` };
  },

  connectOutgoing(c, ctx) {
    const record = ctx.record ? ` record="record-from-answer-dual" recordingStatusCallback="${xml(ctx.statusUrl)}"` : "";
    return {
      contentType: "text/xml",
      body: `<?xml version="1.0" encoding="UTF-8"?><Response><Dial callerId="${xml(ctx.callerId)}" action="${xml(ctx.statusUrl)}"${record}><Number statusCallbackEvent="answered completed" statusCallback="${xml(ctx.statusUrl)}">${xml(ctx.to)}</Number></Dial></Response>`,
    };
  },

  parseStatus(req: VoiceWebhook) {
    const p = req.params;
    const sid = p.ParentCallSid || p.CallSid;
    if (!sid) return null;
    if (p.RecordingUrl) return { externalId: sid, status: "COMPLETED", recordingUrl: `${p.RecordingUrl}.mp3`, durationSec: Number(p.RecordingDuration || 0) || undefined };
    // Dial action: how the forwarded leg ended.
    if (p.DialCallStatus) {
      const s = p.DialCallStatus === "completed" ? "COMPLETED" : p.DialCallStatus === "answered" ? "IN_PROGRESS" : "MISSED";
      return { externalId: sid, status: s, durationSec: Number(p.DialCallDuration || 0) || undefined };
    }
    const status = TWILIO_STATUS[p.CallStatus ?? ""];
    if (!status) return null;
    return { externalId: sid, status, durationSec: p.CallDuration ? Number(p.CallDuration) : undefined };
  },
};

/**
 * Demo line: no real calls. The Call center shows a "Simulate an incoming call" button and a
 * softphone that pretends to connect, so the whole flow (ring, answer, notes, order) can be tried.
 */
export const demoLine: TelephonyProvider = {
  key: "demo",
  name: "Demo line (no real calls)",
  countries: ["*"],
  softphone: "demo",
  credentials: [{ key: "number", label: "Number to show", secret: false, required: false, help: "Any number, e.g. 09610-000000" }],
  async clientToken() {
    return { token: null, ttlSeconds: 86400 };
  },
};
