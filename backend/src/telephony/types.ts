import type { BaseProvider, Credentials } from "../integrations/common.ts";
import type { CallStatus } from "../generated/prisma/enums.ts";

/**
 * A phone line that rings in the browser (Twilio, a SIP / hosted PBX provider, a local BD IP-telephony
 * operator...). Agents answer and dial from the Call center page; no desk phone needed.
 * Register new ones in registry.ts.
 */
export interface TelephonyProvider extends BaseProvider {
  /** Which browser softphone the frontend loads: "twilio" for the Twilio Voice JS SDK, "demo" for the built-in simulator. */
  softphone: "twilio" | "demo";
  /** Short-lived token the agent's browser uses to register and place calls. */
  clientToken(creds: Credentials, identity: string): Promise<{ token: string | null; sdkUrl?: string; ttlSeconds: number }>;
  /** Reject webhooks that are not from the provider. url is the full public URL the provider called. */
  verifyWebhook?(creds: Credentials, req: VoiceWebhook): void;
  /** Answer a call coming in to the shop's number: ring every agent's browser. Returns markup for the provider. */
  answerIncoming?(creds: Credentials, ctx: { identities: string[]; dialDoneUrl: string; statusUrl: string; record: boolean; greeting?: string }): VoiceReply;
  /** A browser asked to dial a number: connect it, showing the shop's number as caller ID. */
  connectOutgoing?(creds: Credentials, ctx: { to: string; callerId: string; statusUrl: string; record: boolean }): VoiceReply;
  /** Read a status callback: ringing, answered, finished, missed... */
  parseStatus?(req: VoiceWebhook): CallEvent | null;
}

export interface VoiceWebhook {
  url: string;
  headers: Record<string, string | string[] | undefined>;
  params: Record<string, string>;
}

export interface VoiceReply {
  contentType: string;
  body: string;
}

export interface CallEvent {
  externalId: string;
  status: CallStatus;
  durationSec?: number;
  recordingUrl?: string;
}

export type { Credentials };
