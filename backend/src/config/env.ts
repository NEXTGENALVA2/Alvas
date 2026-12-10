import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(4000),
  HOST: z.string().default("0.0.0.0"),
  PUBLIC_URL: z.string().default("http://localhost:4000"),
  CORS_ORIGINS: z.string().default("http://localhost:3000,http://localhost:4173"),

  DATABASE_URL: z.string().min(1),
  // Leave REDIS_URL empty to run every job inside the API process (handy on a laptop).
  REDIS_URL: z.string().optional().default(""),
  RUN_WORKERS_IN_API: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),

  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  ACCESS_TOKEN_TTL: z.string().default("15m"),
  REFRESH_TOKEN_DAYS: z.coerce.number().default(30),
  // 64 hex characters = 32 bytes, used for AES-256-GCM on channel tokens and courier keys.
  ENCRYPTION_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/, "ENCRYPTION_KEY must be 64 hex characters"),

  // AI. With no key the backend uses a built-in rule-based replier so you can demo without cost.
  AI_PROVIDER: z.enum(["claude", "mock"]).optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  AI_MODEL: z.string().default("claude-opus-5-5"),
  AI_EFFORT: z.enum(["low", "medium", "high"]).default("low"),

  // Channels
  META_APP_SECRET: z.string().optional(),
  META_VERIFY_TOKEN: z.string().default("dakghor-verify"),
  META_GRAPH_VERSION: z.string().default("v23.0"),
  TELEGRAM_WEBHOOK_SECRET: z.string().optional(),

  // Couriers
  STEADFAST_BASE_URL: z.string().default("https://portal.packzy.com/api/v1"),
  COURIER_MODE: z.enum(["live", "mock"]).default("mock"),
  // Set to true to actually call channel APIs (Telegram, Meta). False logs outbound messages only.
  CHANNELS_LIVE: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment:\n" + parsed.error.issues.map((i) => ` - ${i.path.join(".")}: ${i.message}`).join("\n"));
  process.exit(1);
}

export const env = {
  ...parsed.data,
  AI_PROVIDER: parsed.data.AI_PROVIDER ?? (parsed.data.ANTHROPIC_API_KEY ? "claude" : "mock"),
};
export type Env = typeof env;
