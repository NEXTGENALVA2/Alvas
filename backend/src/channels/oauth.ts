import { createHash, randomBytes } from "node:crypto";
import { env } from "../config/env.ts";
import { decrypt, encrypt } from "../lib/crypto.ts";
import type { ChannelType } from "../generated/prisma/enums.ts";
import { OAUTH_PROVIDERS, PLATFORM, type OAuthProvider } from "./platforms.ts";

/**
 * One-click connect for every platform with an OAuth app configured in .env, and the same account lookups used to
 * check a pasted token. Tokens and refresh tokens are stored encrypted on the channel; accessToken() in tokens.ts
 * refreshes them before they expire.
 */
export interface Tokens {
  accessToken: string;
  refreshToken?: string | null;
  expiresAt?: Date | null;
}
/** One page, profile, blog or location the login gives access to. A login can bring several. */
export interface FoundAccount {
  type: ChannelType;
  externalId: string;
  name: string;
  tokens: Tokens;
  settings?: Record<string, unknown>;
}

const keyOf = (p: OAuthProvider) => ({ id: (env as any)[p.idEnv] as string | undefined, secret: (env as any)[p.secretEnv] as string | undefined });
const providerFor = (type: ChannelType) => {
  const o = PLATFORM[type]?.oauth;
  return o ? { ...o, p: OAUTH_PROVIDERS[o.provider] } : null;
};
const urlOf = (u: string) => u.replace("{v}", env.META_GRAPH_VERSION);
export const redirectUri = (type: ChannelType) => `${env.PUBLIC_URL.replace(/\/$/, "")}/api/v1/channels/oauth/${type}/callback`;

/** The platform has an OAuth app in .env, so the frontend can show a Connect button. */
export function oauthReady(type: ChannelType): boolean {
  const o = providerFor(type);
  if (!o) return false;
  const k = keyOf(o.p);
  return !!(k.id && k.secret);
}

async function json(res: Response, who: string): Promise<any> {
  const text = await res.text();
  let data: any = text;
  try {
    data = JSON.parse(text);
  } catch {}
  if (!res.ok) {
    const msg = typeof data === "object" ? data.error_description || data.error?.message || data.message || data.error || JSON.stringify(data) : String(data);
    throw new Error(`${who}: ${String(msg).slice(0, 240)}`);
  }
  return data;
}
const get = (url: string, token: string, who: string, headers: Record<string, string> = {}) => fetch(url, { headers: { Authorization: `Bearer ${token}`, ...headers }, signal: AbortSignal.timeout(20000) }).then((r) => json(r, who));

/* ---------- start ---------- */
interface State {
  t: ChannelType;
  w: string;
  u: string | null;
  v?: string;
  e: number;
}
export function oauthStartUrl(type: ChannelType, workspaceId: string, userId: string | null): string {
  const o = providerFor(type);
  if (!o || !oauthReady(type)) throw new Error(`${PLATFORM[type]?.label ?? type} has no OAuth app set up on this server`);
  const k = keyOf(o.p);
  const verifier = o.p.pkce ? randomBytes(48).toString("base64url") : undefined;
  const state: State = { t: type, w: workspaceId, u: userId, v: verifier, e: Date.now() + 15 * 60_000 };
  const q = new URLSearchParams({ response_type: "code", [o.p.clientIdParam ?? "client_id"]: k.id!, redirect_uri: redirectUri(type), scope: o.scopes.join(o.p.scopeSep), state: encrypt(JSON.stringify(state)), ...(o.p.extraAuth ?? {}) });
  // Facebook Login for Business: a configuration (made in the Meta app) replaces the scope list.
  if (o.p === OAUTH_PROVIDERS.meta && env.META_LOGIN_CONFIG_ID) {
    q.delete("scope");
    q.set("config_id", env.META_LOGIN_CONFIG_ID);
  }
  if (verifier) {
    q.set("code_challenge", createHash("sha256").update(verifier).digest("base64url"));
    q.set("code_challenge_method", "S256");
  }
  return `${urlOf(o.p.authUrl)}?${q}`;
}

export function readState(raw: string, type: ChannelType): State {
  let s: State;
  try {
    s = JSON.parse(decrypt(raw));
  } catch {
    throw new Error("The login link is not valid. Start again from Channels.");
  }
  if (s.t !== type) throw new Error("The login came back for a different platform. Start again from Channels.");
  if (s.e < Date.now()) throw new Error("The login took too long. Start again from Channels.");
  return s;
}

/* ---------- code -> tokens ---------- */
async function tokenRequest(type: ChannelType, params: Record<string, string>): Promise<Tokens> {
  const o = providerFor(type)!;
  const k = keyOf(o.p);
  const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded", accept: "application/json" };
  const body = new URLSearchParams(params);
  if (o.p.basicAuth) headers.authorization = `Basic ${Buffer.from(`${k.id}:${k.secret}`).toString("base64")}`;
  else {
    body.set(o.p.clientIdParam ?? "client_id", k.id!);
    body.set("client_secret", k.secret!);
  }
  if (o.provider === "reddit") headers["user-agent"] = "web:dakghor-posts:1.0";
  const j = await fetch(urlOf(o.p.tokenUrl), { method: "POST", headers, body, signal: AbortSignal.timeout(20000) }).then((r) => json(r, `${o.p.label} login`));
  const data = j.data && j.data.access_token ? j.data : j; // TikTok wraps older responses in data
  if (!data.access_token) throw new Error(`${o.p.label} login did not return a token`);
  return { accessToken: data.access_token, refreshToken: data.refresh_token ?? null, expiresAt: data.expires_in ? new Date(Date.now() + Number(data.expires_in) * 1000) : null };
}

export async function exchangeCode(type: ChannelType, code: string, state: State): Promise<Tokens> {
  const o = providerFor(type)!;
  const k = keyOf(o.p);
  if (o.provider === "meta") {
    // Short user token -> long-lived user token. Page tokens taken from it do not expire.
    const v = env.META_GRAPH_VERSION;
    const first = await fetch(`https://graph.facebook.com/${v}/oauth/access_token?${new URLSearchParams({ client_id: k.id!, client_secret: k.secret!, redirect_uri: redirectUri(type), code })}`).then((r) => json(r, "Facebook login"));
    const long = await fetch(`https://graph.facebook.com/${v}/oauth/access_token?${new URLSearchParams({ grant_type: "fb_exchange_token", client_id: k.id!, client_secret: k.secret!, fb_exchange_token: first.access_token })}`).then((r) => json(r, "Facebook login"));
    return { accessToken: long.access_token, expiresAt: long.expires_in ? new Date(Date.now() + long.expires_in * 1000) : null };
  }
  const t = await tokenRequest(type, { grant_type: "authorization_code", code, redirect_uri: redirectUri(type), ...(state.v ? { code_verifier: state.v } : {}) });
  if (o.provider === "threads") {
    // Short-lived (1 hour) -> long-lived (60 days). The long-lived token refreshes itself.
    const long = await fetch(`https://graph.threads.net/access_token?${new URLSearchParams({ grant_type: "th_exchange_token", client_secret: k.secret!, access_token: t.accessToken })}`).then((r) => json(r, "Threads login"));
    return { accessToken: long.access_token, refreshToken: long.access_token, expiresAt: new Date(Date.now() + Number(long.expires_in ?? 5_184_000) * 1000) };
  }
  return t;
}

/** A fresh access token from the refresh token. */
export async function refreshTokens(type: ChannelType, refreshToken: string): Promise<Tokens> {
  const o = providerFor(type);
  if (!o) throw new Error("This platform has no token refresh");
  if (o.provider === "threads") {
    const j = await fetch(`https://graph.threads.net/refresh_access_token?${new URLSearchParams({ grant_type: "th_refresh_token", access_token: refreshToken })}`).then((r) => json(r, "Threads"));
    return { accessToken: j.access_token, refreshToken: j.access_token, expiresAt: new Date(Date.now() + Number(j.expires_in ?? 5_184_000) * 1000) };
  }
  const t = await tokenRequest(type, { grant_type: "refresh_token", refresh_token: refreshToken });
  return { ...t, refreshToken: t.refreshToken ?? refreshToken };
}

/* ---------- which accounts the token reaches ---------- */
export async function accountsFor(type: ChannelType, t: Tokens): Promise<FoundAccount[]> {
  const tok = t.accessToken;
  switch (type) {
    case "MESSENGER":
    case "INSTAGRAM": {
      const v = env.META_GRAPH_VERSION;
      const pages = await get(`https://graph.facebook.com/${v}/me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&limit=100`, tok, "Facebook");
      const out: FoundAccount[] = [];
      for (const p of pages.data ?? []) {
        out.push({ type: "MESSENGER", externalId: p.id, name: p.name, tokens: { accessToken: p.access_token } });
        if (p.instagram_business_account) out.push({ type: "INSTAGRAM", externalId: p.instagram_business_account.id, name: `@${p.instagram_business_account.username}`, tokens: { accessToken: p.access_token } });
        // Messages and comments come to our webhook only after the page subscribes the app.
        await fetch(`https://graph.facebook.com/${v}/${p.id}/subscribed_apps?subscribed_fields=messages,messaging_postbacks,feed&access_token=${encodeURIComponent(p.access_token)}`, { method: "POST" }).catch(() => {});
      }
      if (!out.length) throw new Error("No Facebook page came with this login. Pick your pages on the Facebook screen.");
      return out;
    }
    case "YOUTUBE": {
      const j = await get("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", tok, "YouTube");
      if (!j.items?.length) throw new Error("This Google account has no YouTube channel");
      return j.items.map((c: any) => ({ type, externalId: c.id, name: c.snippet.title, tokens: t }));
    }
    case "GOOGLE_BUSINESS": {
      const accounts = await get("https://mybusinessaccountmanagement.googleapis.com/v1/accounts", tok, "Google Business");
      const out: FoundAccount[] = [];
      for (const a of accounts.accounts ?? []) {
        const locs = await get(`https://mybusinessbusinessinformation.googleapis.com/v1/${a.name}/locations?readMask=name,title&pageSize=100`, tok, "Google Business");
        for (const l of locs.locations ?? []) out.push({ type, externalId: `${a.name}/${l.name}`, name: l.title, tokens: t });
      }
      if (!out.length) throw new Error("This Google account manages no business location");
      return out;
    }
    case "X": {
      const j = await get("https://api.x.com/2/users/me", tok, "X");
      return [{ type, externalId: j.data.id, name: `@${j.data.username}`, tokens: t }];
    }
    case "THREADS": {
      const j = await get(`https://graph.threads.net/v1.0/me?fields=id,username&access_token=${encodeURIComponent(tok)}`, tok, "Threads");
      return [{ type, externalId: j.id, name: `@${j.username}`, tokens: t }];
    }
    case "LINKEDIN": {
      const j = await get("https://api.linkedin.com/v2/userinfo", tok, "LinkedIn");
      return [{ type, externalId: `urn:li:person:${j.sub}`, name: j.name, tokens: t }];
    }
    case "PINTEREST": {
      const me = await get("https://api.pinterest.com/v5/user_account", tok, "Pinterest");
      const boards = await get("https://api.pinterest.com/v5/boards?page_size=100", tok, "Pinterest");
      const list = (boards.items ?? []).map((b: any) => ({ value: b.id, label: b.name }));
      return [{ type, externalId: me.username, name: me.username, tokens: t, settings: { boardId: list[0]?.value, boards: list } }];
    }
    case "REDDIT": {
      const me = await get("https://oauth.reddit.com/api/v1/me", tok, "Reddit", { "user-agent": "web:dakghor-posts:1.0" });
      return [{ type, externalId: me.name, name: `u/${me.name}`, tokens: t, settings: { subreddit: `u_${me.name}` } }];
    }
    case "TUMBLR": {
      const j = await get("https://api.tumblr.com/v2/user/info", tok, "Tumblr");
      return (j.response?.user?.blogs ?? []).map((b: any) => ({ type, externalId: b.name, name: b.title || b.name, tokens: t }));
    }
    case "TIKTOK": {
      const j = await get("https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name", tok, "TikTok");
      return [{ type, externalId: j.data.user.open_id, name: j.data.user.display_name, tokens: t }];
    }
    default:
      throw new Error(`${PLATFORM[type]?.label ?? type} has no account lookup`);
  }
}

/** Check pasted credentials with the platform, and get the account's name. */
export async function verifyPasted(type: ChannelType, v: { externalId?: string; token?: string; secret?: string; settings: Record<string, string> }): Promise<{ name?: string; externalId?: string }> {
  switch (type) {
    case "BLUESKY": {
      const pds = (v.settings.pds || "https://bsky.social").replace(/\/$/, "");
      const j = await fetch(`${pds}/xrpc/com.atproto.server.createSession`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ identifier: v.externalId, password: v.secret }) }).then((r) => json(r, "Bluesky"));
      return { name: j.handle, externalId: j.handle };
    }
    case "MASTODON": {
      const base = v.settings.instance.replace(/\/$/, "");
      const j = await get(`${base}/api/v1/accounts/verify_credentials`, v.token!, "Mastodon");
      // Account ids repeat across servers, so the server is part of the id.
      return { name: `@${j.acct}@${new URL(base).host}`, externalId: `${new URL(base).host}/${j.id}` };
    }
    case "DISCORD": {
      const j = await fetch(v.secret!).then((r) => json(r, "Discord"));
      return { name: j.name, externalId: j.id };
    }
    case "WHATSAPP":
    case "MESSENGER":
    case "INSTAGRAM": {
      const j = await get(`https://graph.facebook.com/${env.META_GRAPH_VERSION}/${v.externalId}?fields=${type === "WHATSAPP" ? "display_phone_number,verified_name" : type === "INSTAGRAM" ? "username" : "name"}`, v.token!, "Meta");
      return { name: j.name || (j.username ? `@${j.username}` : j.display_phone_number) };
    }
    default: {
      const found = await accountsFor(type, { accessToken: v.token! });
      const pick = (v.externalId && found.find((f) => f.externalId === v.externalId)) || found[0];
      return { name: pick?.name, externalId: v.externalId || pick?.externalId };
    }
  }
}
