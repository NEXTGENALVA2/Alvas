/**
 * Gets a fresh clone ready to run: .env files, packages, database, tables and demo data.
 * Safe to run again: it never overwrites a .env file or data that is already there.
 *
 *   npm run setup                       built-in Postgres, nothing else to install
 *   npm run setup -- --docker           Postgres and Redis from backend/docker-compose.yml
 *   npm run setup -- --database=<url>   a Postgres of your own
 *   npm run setup -- --reseed           put the demo shop back as it was (deletes its changes)
 *   npm run setup -- --no-seed          no demo data
 *   npm run setup -- --api-port=4100 --web-port=3100 --db-name=alvas2   when the usual ones are taken
 */
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { BACKEND, BACKEND_ENV, FRONTEND, FRONTEND_ENV, PRISMA, blue, bold, checkNode, ensureBuiltInDb, fail, isBuiltIn, listening, ok, readEnv, run, startBuiltInDb, step, waitFor, withEnv } from "./lib.mjs";

const text = { type: "string" };
const flag = { type: "boolean", default: false };
let options;
try {
  options = parseArgs({ options: { docker: flag, database: text, reseed: flag, "no-seed": flag, "api-port": text, "web-port": text, "db-name": text } }).values;
} catch (e) {
  fail(e.message);
}
const prisma = (...args) => run(process.execPath, [PRISMA, ...args], { cwd: BACKEND, env: { ...process.env, PRISMA_HIDE_UPDATE_MESSAGE: "1" } });

async function install(cwd, name) {
  // "ci" installs exactly what package-lock.json says; it starts by removing node_modules, so only on a fresh clone.
  const command = fs.existsSync(path.join(cwd, "node_modules")) ? "install" : "ci";
  await run(`npm ${command} --no-audit --no-fund --loglevel=error`, [], { cwd, shell: true });
  ok(`${name} packages`);
}

async function main() {
  checkNode();

  step("1/5  Packages (a few minutes the first time)");
  await Promise.all([install(BACKEND, "backend"), install(FRONTEND, "frontend")]);

  step("2/5  Settings (.env files)");
  if (fs.existsSync(BACKEND_ENV)) {
    ok("backend/.env is already there, left as it is");
  } else {
    const api = options["api-port"] ?? "4000";
    const web = options["web-port"] ?? "3000";
    const name = options["db-name"] ?? "alvas";
    const values = {
      PORT: api,
      PUBLIC_URL: `http://localhost:${api}`,
      FRONTEND_URL: `http://localhost:${web}`,
      CORS_ORIGINS: `http://localhost:${web}`,
      JWT_SECRET: randomBytes(48).toString("base64url"),
      ENCRYPTION_KEY: randomBytes(32).toString("hex"),
    };
    // With Docker the addresses in .env.example are already right.
    if (!options.docker) {
      values.REDIS_URL = ""; // background jobs run inside the API
      if (options.database) values.DATABASE_URL = options.database;
      else Object.assign(values, { DATABASE_URL: await startBuiltInDb(name), DATABASE_POOL_MAX: "1", LOCAL_DB_NAME: name });
    }
    fs.writeFileSync(BACKEND_ENV, withEnv(fs.readFileSync(`${BACKEND_ENV}.example`, "utf8"), values));
    ok("backend/.env made, with new secret keys");
  }
  const api = readEnv(BACKEND_ENV, "PORT") || "4000";
  if (fs.existsSync(FRONTEND_ENV)) {
    ok("frontend/.env.local is already there, left as it is");
  } else {
    const values = { NEXT_PUBLIC_API_URL: `http://localhost:${api}`, NEXT_PUBLIC_SITE_URL: `http://localhost:${options["web-port"] ?? "3000"}` };
    fs.writeFileSync(FRONTEND_ENV, withEnv(fs.readFileSync(path.join(FRONTEND, ".env.example"), "utf8"), values));
    ok("frontend/.env.local made");
  }

  step("3/5  Database");
  const url = readEnv(BACKEND_ENV, "DATABASE_URL");
  if (!url) fail("DATABASE_URL is empty in backend/.env.");
  // The built-in database takes one connection at a time, so a running backend would block the next steps.
  if (isBuiltIn(url) && (await listening(api))) fail(`Something is running on port ${api}. If it is this backend, stop it (Ctrl+C in its terminal) and run setup again.`);
  if (options.docker) await run("docker", ["compose", "up", "-d", "postgres", "redis"], { cwd: BACKEND });
  await ensureBuiltInDb();
  const db = new URL(readEnv(BACKEND_ENV, "DATABASE_URL"));
  if (!(await waitFor(db.port || 5432, options.docker ? 60 : 10, db.hostname))) fail(`No database answers at ${db.host}. Start it, or check DATABASE_URL in backend/.env.`);
  ok(`running at ${db.host}`);

  step("4/5  Tables");
  await prisma("generate");
  await prisma("migrate", "deploy");

  step("5/5  Demo shop");
  if (options["no-seed"]) ok("skipped");
  else if (!options.reseed && (await run(process.execPath, ["scripts/has-data.mjs"], { cwd: BACKEND, quiet: true })).includes("yes")) ok("the database already has data, left as it is (add -- --reseed to reset the demo shop)");
  else await run(process.execPath, ["node_modules/tsx/dist/cli.mjs", "prisma/seed.ts"], { cwd: BACKEND });

  const site = readEnv(FRONTEND_ENV, "NEXT_PUBLIC_SITE_URL");
  console.log(`\n${bold("Ready.")} Now run ${blue("npm run dev")} and open ${blue(site)}\nDemo login: ayesha@example.com, password password123\n`);
}

main().catch((e) => fail(e.message));
