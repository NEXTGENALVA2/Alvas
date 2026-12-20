import type { InjectOptions } from "fastify";
import { buildApp } from "../src/app.ts";
import { registerJobs } from "../src/jobs/index.ts";
import { prisma } from "../src/lib/prisma.ts";

if (process.env.ALVAS_TEST !== "1") throw new Error("Run the tests with `npm test`. It uses a separate database; running vitest directly would change your shop.");

registerJobs();
export const app = await buildApp();
export { prisma };

let visitor = 0;
/** A new address for each sign-in, so the login rate limit doesn't stop the tests. */
export const newAddress = () => `10.1.${Math.floor(++visitor / 250)}.${(visitor % 250) + 1}`;

export async function call(method: InjectOptions["method"], url: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await app.inject({ method, url: `/api/v1${url}`, payload: body as InjectOptions["payload"], headers });
  let json: any = null;
  try {
    json = res.json();
  } catch {
    // HTML or CSV
  }
  return { status: res.statusCode, body: json, text: res.body, headers: res.headers };
}

/** Signs in and returns a function that calls the API as that person. */
export async function signIn(email: string, password = "password123") {
  const r = await call("POST", "/auth/login", { email, password }, { "x-forwarded-for": newAddress() });
  if (r.status !== 200) throw new Error(`Sign-in as ${email} failed: ${r.text}`);
  const headers = { authorization: `Bearer ${r.body.accessToken}`, "x-workspace-id": r.body.user.workspaces[0]?.id ?? "" };
  return Object.assign((method: InjectOptions["method"], url: string, body?: unknown) => call(method, url, body, headers), { workspaceId: headers["x-workspace-id"], token: r.body.accessToken as string });
}
