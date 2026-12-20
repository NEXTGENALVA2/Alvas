/** Shared helpers for setup.mjs and dev.mjs. Plain Node, so they run before anything is installed. */
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

export const ROOT = path.resolve(import.meta.dirname, "..");
export const BACKEND = path.join(ROOT, "backend");
export const FRONTEND = path.join(ROOT, "frontend");
export const BACKEND_ENV = path.join(BACKEND, ".env");
export const FRONTEND_ENV = path.join(FRONTEND, ".env.local");
export const PRISMA = path.join(BACKEND, "node_modules", "prisma", "build", "index.js");

const tty = process.stdout.isTTY;
const paint = (code) => (s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);
export const bold = paint(1);
export const green = paint(32);
export const blue = paint(36);
export const step = (s) => console.log(`\n${bold(s)}`);
export const ok = (s) => console.log(`  ${green("ok")} ${s}`);
export function fail(message) {
  console.error(`\n${paint(31)("Stopped:")} ${message}\n`);
  process.exit(1);
}

export function checkNode() {
  if (Number(process.versions.node.split(".")[0]) < 22) fail(`Node.js 22 or newer is needed, this is ${process.version}. Get it from https://nodejs.org`);
}

/** One value from a .env file, without quotes or a trailing comment. */
export function readEnv(file, key) {
  if (!fs.existsSync(file)) return undefined;
  const m = fs.readFileSync(file, "utf8").match(new RegExp(`^${key}=(?:"([^"]*)"|([^#\\r\\n]*))`, "m"));
  return m ? (m[1] ?? m[2]).trim() : undefined;
}
/** Sets values in .env text and keeps every comment and other line. */
export function withEnv(text, values) {
  for (const [key, value] of Object.entries(values)) {
    const line = `${key}="${value}"`;
    const at = new RegExp(`^${key}=.*$`, "m");
    text = at.test(text) ? text.replace(at, () => line) : `${text.trimEnd()}\n${line}\n`;
  }
  return text;
}

/** Runs a program and waits. Resolves with what it printed. */
export function run(command, args, { cwd = ROOT, env = process.env, quiet = false, shell = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, shell, stdio: ["ignore", quiet ? "pipe" : "inherit", quiet ? "pipe" : "inherit"] });
    let out = "";
    child.stdout?.on("data", (d) => (out += d));
    child.stderr?.on("data", (d) => (out += d));
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve(out) : reject(new Error(`${path.basename(command)} ${args.map((a) => path.basename(a)).join(" ")} failed (code ${code})\n${out}`))));
  });
}

/** Is something listening on this port? */
export const listening = (port, host = "localhost") =>
  new Promise((resolve) => {
    const s = net.connect({ port: Number(port), host });
    const done = (yes) => (s.destroy(), resolve(yes));
    s.setTimeout(1500, () => done(false));
    s.once("connect", () => done(true));
    s.once("error", () => done(false));
  });
export async function waitFor(port, seconds, host) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await new Promise((r) => setTimeout(r, 400))) if (await listening(port, host)) return true;
  return false;
}

/** The Postgres that comes with Prisma (no Docker, no install) always uses the database "template1". */
export const isBuiltIn = (url) => /@(localhost|127\.0\.0\.1):\d+\/template1\b/.test(url ?? "");

/** Starts the built-in Postgres, or finds it running, and returns its address. */
export async function startBuiltInDb(name) {
  const env = { ...process.env };
  delete env.PORT; // Prisma would take the backend's port for itself.
  // Run from scripts/, where there is no .env for Prisma to read a PORT from.
  const out = await run(process.execPath, [PRISMA, "dev", "--name", name, "--detach"], { cwd: import.meta.dirname, env, quiet: true });
  const url = out.match(/postgres(?:ql)?:\/\/\S+/)?.[0];
  if (!url) throw new Error(`The built-in database did not give its address:\n${out}`);
  return url;
}
/** Starts the built-in database if it is off, and keeps DATABASE_URL in backend/.env right. */
export async function ensureBuiltInDb() {
  const url = readEnv(BACKEND_ENV, "DATABASE_URL");
  if (!isBuiltIn(url) || (await listening(new URL(url).port))) return;
  const name = readEnv(BACKEND_ENV, "LOCAL_DB_NAME") || "alvas";
  const now = await startBuiltInDb(name);
  if (new URL(now).port !== new URL(url).port) fs.writeFileSync(BACKEND_ENV, withEnv(fs.readFileSync(BACKEND_ENV, "utf8"), { DATABASE_URL: now }));
  ok(`database "${name}" started`);
}
