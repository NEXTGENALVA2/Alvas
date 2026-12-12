import { makeRegistry } from "../integrations/common.ts";
import type { TelephonyProvider } from "./types.ts";
import { demoLine, twilio } from "./providers.ts";

/**
 * All phone line providers. To add a local operator or a SIP / hosted PBX service, implement
 * TelephonyProvider (a browser softphone + webhooks) and list it here.
 */
export const phoneProviders = makeRegistry<TelephonyProvider>("phone provider", [twilio, demoLine]);
