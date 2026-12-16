import type { Channel } from "../generated/prisma/client.ts";
import { prisma } from "../lib/prisma.ts";
import { decrypt, encrypt } from "../lib/crypto.ts";
import { notify } from "../lib/notify.ts";
import { PLATFORM } from "./platforms.ts";
import { refreshTokens } from "./oauth.ts";

/**
 * The channel's access token, refreshed first if it expires within two minutes (X tokens last 2 hours, Reddit and
 * Google 1 hour, Pinterest 30 days, Threads 60 days). With no way to refresh, the channel is marked for reconnecting.
 */
export async function accessToken(channel: Channel): Promise<string> {
  const label = PLATFORM[channel.type]?.label ?? channel.type;
  if (!channel.accessTokenEnc) throw new Error(`${channel.name} has no ${label} login: connect it again in Channels`);
  const expiring = channel.tokenExpiresAt && channel.tokenExpiresAt.getTime() < Date.now() + 120_000;
  if (!expiring) return decrypt(channel.accessTokenEnc);
  if (!channel.refreshTokenEnc) return needsReconnect(channel, `The ${label} login for ${channel.name} has expired: connect it again in Channels`);
  try {
    const t = await refreshTokens(channel.type, decrypt(channel.refreshTokenEnc));
    const data = { accessTokenEnc: encrypt(t.accessToken), refreshTokenEnc: t.refreshToken ? encrypt(t.refreshToken) : channel.refreshTokenEnc, tokenExpiresAt: t.expiresAt ?? null };
    await prisma.channel.update({ where: { id: channel.id }, data });
    Object.assign(channel, data);
    return t.accessToken;
  } catch (err: any) {
    return needsReconnect(channel, `${label} did not renew the login for ${channel.name} (${String(err?.message ?? err).slice(0, 120)}): connect it again in Channels`);
  }
}

async function needsReconnect(channel: Channel, message: string): Promise<never> {
  if (channel.status !== "NEEDS_RECONNECT") {
    await prisma.channel.update({ where: { id: channel.id }, data: { status: "NEEDS_RECONNECT" } });
    await notify(channel.workspaceId, { type: "channel", title: `${channel.name} needs reconnecting`, body: message, link: "/channels" }).catch(() => {});
  }
  throw new Error(message);
}
