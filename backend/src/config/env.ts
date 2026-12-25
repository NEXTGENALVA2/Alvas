import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(4000),
  HOST: z.string().default("0.0.0.0"),
  PUBLIC_URL: z.string().default("http://localhost:4000"),
  CORS_ORIGINS: z.string().default("http://localhost:3000,http://localhost:4173"),

  DATABASE_URL: z.string().min(1),
  /** Max pooled DB connections. Set 1 for `prisma dev` (PGlite), which serves one connection at a time. */
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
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
  // 64 hex characters, or any random text of 32+ characters (hosts like Render generate those); it is hashed to 32 bytes.
  ENCRYPTION_KEY: z.string().refine((v) => /^[0-9a-fA-F]{64}$/.test(v) || v.length >= 32, "ENCRYPTION_KEY must be 64 hex characters or 32+ random characters"),

  // AI. With no key the backend uses a built-in rule-based replier so you can demo without cost.
  AI_PROVIDER: z.enum(["claude", "mock"]).optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  AI_MODEL: z.string().default("claude-opus-5-5"),
  AI_EFFORT: z.enum(["low", "medium", "high"]).default("low"),
  // Voice message transcription (speech to text). Claude can't hear audio, so this uses OpenAI or Deepgram.
  OPENAI_API_KEY: z.string().optional(),
  TRANSCRIBE_MODEL: z.string().default("gpt-4o-transcribe"),
  DEEPGRAM_API_KEY: z.string().optional(),

  // Email for password resets and invites. Any SMTP account works; without SMTP_HOST nothing is sent.
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  /** The sender, such as "Dakghor <hello@your-shop.com>". Empty = SMTP_USER. */
  MAIL_FROM: z.string().optional(),

  // Pictures and videos. local = a folder here (served at PUBLIC_URL/files). s3 = Cloudflare R2, Amazon S3 or any S3-compatible bucket.
  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  STORAGE_DIR: z.string().default("./uploads"),
  /** Most each shop may keep, in MB. */
  STORAGE_LIMIT_MB: z.coerce.number().int().positive().default(2048),
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default("auto"),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  /** The public address of the bucket, such as https://media.your-shop.com or https://pub-xxxx.r2.dev */
  S3_PUBLIC_URL: z.string().optional(),

  // Channels
  META_APP_SECRET: z.string().optional(),
  META_VERIFY_TOKEN: z.string().default("dakghor-verify"),
  META_GRAPH_VERSION: z.string().default("v23.0"),
  TELEGRAM_WEBHOOK_SECRET: z.string().optional(),
  /** Where the dashboard runs. OAuth logins, invite links and password reset links open here. */
  FRONTEND_URL: z.string().default("http://localhost:3000"),
  /** Requests per minute per address. The dashboard loads every open chat on each refresh (about 120 requests). */
  RATE_LIMIT_MAX: z.coerce.number().int().min(60).default(1000),
  /**
   * OAuth apps for one-click "Connect" buttons. Each is optional: without it, that platform is connected by pasting
   * a token. Register `${PUBLIC_URL}/api/v1/channels/oauth/<TYPE>/callback` as the redirect URL in each app.
   */
  META_APP_ID: z.string().optional(),
  /** Facebook Login for Business: the configuration id (Facebook Login for Business → Configurations). Used instead of the scope list when set. */
  META_LOGIN_CONFIG_ID: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  X_CLIENT_ID: z.string().optional(),
  X_CLIENT_SECRET: z.string().optional(),
  LINKEDIN_CLIENT_ID: z.string().optional(),
  LINKEDIN_CLIENT_SECRET: z.string().optional(),
  /** LinkedIn REST API version (YYYYMM). LinkedIn retires each version about a year after release. */
  LINKEDIN_VERSION: z.string().regex(/^\d{6}$/).default("202610"),
  PINTEREST_APP_ID: z.string().optional(),
  PINTEREST_APP_SECRET: z.string().optional(),
  REDDIT_CLIENT_ID: z.string().optional(),
  REDDIT_CLIENT_SECRET: z.string().optional(),
  THREADS_APP_ID: z.string().optional(),
  THREADS_APP_SECRET: z.string().optional(),
  TUMBLR_CLIENT_ID: z.string().optional(),
  TUMBLR_CLIENT_SECRET: z.string().optional(),
  TIKTOK_CLIENT_KEY: z.string().optional(),
  TIKTOK_CLIENT_SECRET: z.string().optional(),

  // Couriers
  STEADFAST_BASE_URL: z.string().default("https://portal.packzy.com/api/v1"),
  COURIER_MODE: z.enum(["live", "mock"]).default("mock"),
  PATHAO_BASE_URL: z.string().default("https://api-hermes.pathao.com"),
  REDX_BASE_URL: z.string().default("https://openapi.redx.com.bd/v1.0.0-beta"),
  ECOURIER_BASE_URL: z.string().default("https://backoffice.ecourier.com.bd/api"),
  PAPERFLY_BASE_URL: z.string().default("https://api.paperfly.com.bd"),

  // Payment gateways. mock = a built-in test checkout with Pay / Fail buttons; live = call the real gateway.
  PAYMENT_MODE: z.enum(["live", "mock"]).default("mock"),
  // Ad platforms. mock = sample spend and results; live = read Meta, TikTok and Google reporting APIs.
  ADS_MODE: z.enum(["live", "mock"]).default("mock"),
  GOOGLE_ADS_API_VERSION: z.string().default("v21"),
  TIKTOK_API_BASE: z.string().default("https://business-api.tiktok.com/open_api/v1.3"),
  // Set to true to actually call channel APIs (Telegram, Meta). False logs outbound messages only.
  CHANNELS_LIVE: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
});

const parsed = schema
  .superRefine((e, ctx) => {
    // The example keys are public on GitHub, so anyone could sign in with them.
    if (e.NODE_ENV !== "production") return;
    if (e.JWT_SECRET.startsWith("change-me")) ctx.addIssue({ code: "custom", path: ["JWT_SECRET"], message: "still the example value, make your own" });
    if (/^0+$/.test(e.ENCRYPTION_KEY)) ctx.addIssue({ code: "custom", path: ["ENCRYPTION_KEY"], message: "still the example value, make your own" });
    if (e.STORAGE_DRIVER === "s3") for (const k of ["S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "S3_PUBLIC_URL"] as const) if (!e[k]) ctx.addIssue({ code: "custom", path: [k], message: "needed when STORAGE_DRIVER=s3" });
    if (e.SMTP_HOST && !e.MAIL_FROM && !e.SMTP_USER) ctx.addIssue({ code: "custom", path: ["MAIL_FROM"], message: "needed to send email" });
  })
  .safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment:\n" + parsed.error.issues.map((i) => ` - ${i.path.join(".")}: ${i.message}`).join("\n"));
  process.exit(1);
}

export const env = {
  ...parsed.data,
  AI_PROVIDER: parsed.data.AI_PROVIDER ?? (parsed.data.ANTHROPIC_API_KEY ? "claude" : "mock"),
};
export type Env = typeof env;
