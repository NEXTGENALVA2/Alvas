import type { Channel } from "../generated/prisma/client.ts";
import type { ChannelType } from "../generated/prisma/enums.ts";
import type { ChannelAdapter, SendResult } from "./types.ts";
import { telegram } from "./telegram.ts";
import { messenger, instagram, whatsapp } from "./meta.ts";
import { env } from "../config/env.ts";
import { randomToken } from "../lib/crypto.ts";

/** Website chat has no external API: replies reach the visitor through the widget socket and polling. */
const web: ChannelAdapter = {
  async sendMessage() {
    return { externalId: `web_${randomToken(8)}` };
  },
};

const adapters: Record<ChannelType, ChannelAdapter> = {
  MESSENGER: messenger,
  INSTAGRAM: instagram,
  WHATSAPP: whatsapp,
  TELEGRAM: telegram,
  WEB: web,
};

/** When CHANNELS_LIVE=false, outbound calls are logged instead of sent, so local work never messages real people. */
function dryRun(type: ChannelType): ChannelAdapter {
  const fake = async (): Promise<SendResult> => ({ externalId: `dry_${randomToken(8)}` });
  return {
    sendMessage: async (_c, threadId, text) => {
      console.log(`[dry-run ${type}] to ${threadId}: ${text}`);
      return fake();
    },
    replyToComment: async (_c, id, text) => {
      console.log(`[dry-run ${type}] comment ${id} reply: ${text}`);
      return fake();
    },
    privateReply: async (_c, id, text) => {
      console.log(`[dry-run ${type}] private reply to comment ${id}: ${text}`);
      return fake();
    },
    hideComment: async (_c, id, hidden) => console.log(`[dry-run ${type}] comment ${id} hidden=${hidden}`),
    deleteComment: async (_c, id) => console.log(`[dry-run ${type}] comment ${id} deleted`),
  };
}

export function adapterFor(channel: Pick<Channel, "type">): ChannelAdapter {
  if (channel.type === "WEB") return web;
  return env.CHANNELS_LIVE ? adapters[channel.type] : dryRun(channel.type);
}
