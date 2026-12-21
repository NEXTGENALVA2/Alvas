/**
 * Backend tests on a database of their own ("alvas-test"), so the shop you work in is never touched.
 * Set TEST_DATABASE_URL to use another empty Postgres, as the GitHub checks do.
 */
import os from "node:os";
import path from "node:path";
import { BACKEND, PRISMA, checkNode, fail, ok, run, startBuiltInDb } from "./lib.mjs";

const name = "alvas-test";
const bin = (...p) => path.join(BACKEND, "node_modules", ...p);

async function main() {
  checkNode();
  const url = process.env.TEST_DATABASE_URL || (await startBuiltInDb(name));
  const env = {
    ...process.env,
    NODE_ENV: "test",
    ALVAS_TEST: "1",
    DATABASE_URL: url,
    DATABASE_POOL_MAX: process.env.TEST_DATABASE_URL ? "5" : "1",
    JWT_SECRET: "only-for-tests-only-for-tests-only-for-tests",
    ENCRYPTION_KEY: "ab".repeat(32),
    FRONTEND_URL: "http://shop.test",
    PRISMA_HIDE_UPDATE_MESSAGE: "1",
    // Whatever backend/.env says, tests never reach a real service.
    REDIS_URL: "",
    SMTP_HOST: "smtp.test",
    MAIL_FROM: "Dakghor <hello@shop.test>",
    ANTHROPIC_API_KEY: "",
    OPENAI_API_KEY: "",
    DEEPGRAM_API_KEY: "",
    AI_PROVIDER: "mock",
    META_APP_SECRET: "meta-test-secret",
    META_VERIFY_TOKEN: "verify-test",
    CHANNELS_LIVE: "false",
    COURIER_MODE: "mock",
    PAYMENT_MODE: "mock",
    ADS_MODE: "mock",
    STORAGE_DRIVER: "local",
    STORAGE_DIR: path.join(os.tmpdir(), "alvas-test-uploads"),
    PUBLIC_URL: "http://api.test",
  };
  const node = (...args) => run(process.execPath, args, { cwd: BACKEND, env });
  const quiet = (...args) => run(process.execPath, args, { cwd: BACKEND, env, quiet: true });
  try {
    await quiet(PRISMA, "generate");
    await quiet(PRISMA, "migrate", "deploy");
    await quiet(bin("tsx", "dist", "cli.mjs"), "prisma/seed.ts");
    ok("test database ready");
    await node(bin("vitest", "vitest.mjs"), "run", ...process.argv.slice(2));
  } finally {
    if (!process.env.TEST_DATABASE_URL) await run(process.execPath, [PRISMA, "dev", "stop", name], { cwd: import.meta.dirname, quiet: true }).catch(() => {});
  }
}

main().catch((e) => fail(e.message.split("\n").slice(0, 30).join("\n")));
