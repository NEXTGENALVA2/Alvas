/** Starts everything for daily work: the built-in database (if used), the backend and the frontend. Ctrl+C stops both apps. */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { BACKEND, BACKEND_ENV, FRONTEND, FRONTEND_ENV, PRISMA, blue, checkNode, ensureBuiltInDb, fail, green, listening, readEnv, waitFor } from "./lib.mjs";

const apps = [];

function start(name, color, cwd, args) {
  const child = spawn(process.execPath, args, { cwd, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, FORCE_COLOR: process.stdout.isTTY ? "1" : "0" } });
  for (const stream of [child.stdout, child.stderr]) readline.createInterface({ input: stream }).on("line", (line) => console.log(`${color(name)} ${line}`));
  child.on("exit", (code) => stop(`${name.trim()} stopped (code ${code ?? 0}).`, code ?? 0));
  apps.push(child);
}
let stopping = false;
function stop(why, code = 0) {
  if (stopping) return;
  stopping = true;
  if (why) console.log(why);
  for (const a of apps) {
    if (a.exitCode !== null) continue;
    // Windows doesn't pass a stop on to the programs a program started.
    if (process.platform === "win32") spawn("taskkill", ["/pid", String(a.pid), "/T", "/F"], { stdio: "ignore" });
    else a.kill("SIGTERM");
  }
  setTimeout(() => process.exit(code), 1500);
}

async function main() {
  checkNode();
  const next = path.join(FRONTEND, "node_modules", "next", "dist", "bin", "next");
  if (![BACKEND_ENV, FRONTEND_ENV, PRISMA, next].every(fs.existsSync)) fail("This copy isn't set up yet. Run: npm run setup");

  const api = readEnv(BACKEND_ENV, "PORT") || "4000";
  const site = readEnv(FRONTEND_ENV, "NEXT_PUBLIC_SITE_URL") || "http://localhost:3000";
  const web = new URL(site).port || "3000";
  for (const port of [api, web]) if (await listening(port)) fail(`Port ${port} is already in use. Is the project running in another terminal? Stop that one first.`);

  await ensureBuiltInDb();
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => stop("\nStopping..."));
  start("backend ", green, BACKEND, [path.join(BACKEND, "node_modules", "tsx", "dist", "cli.mjs"), "watch", "src/server.ts"]);
  start("frontend", blue, FRONTEND, [next, "dev", "--port", web]);
  if ((await waitFor(api, 60)) && (await waitFor(web, 60))) console.log(`\n  Dashboard  ${blue(site)}\n  API docs   ${blue(`http://localhost:${api}/docs`)}\n  Demo shop  ${blue(`http://localhost:${api}/s/example-gadget`)}\n\n  Ctrl+C stops everything.\n`);
}

main().catch((e) => fail(e.message));
