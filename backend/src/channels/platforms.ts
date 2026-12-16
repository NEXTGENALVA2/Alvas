import type { ChannelType } from "../generated/prisma/enums.ts";

/**
 * Every platform Dakghor connects to, in one place: what it can do, what a post there needs, how to connect it
 * (OAuth when the app keys are set, otherwise the fields to paste), and how it looks in the app.
 * The frontend reads this from GET /channels/platforms, so adding a platform here shows it everywhere.
 */
export type Format = "post" | "reel" | "story";

export interface Field {
  key: string;
  label: string;
  /** Where the value goes on the channel. */
  to: "name" | "externalId" | "token" | "secret" | "setting";
  placeholder?: string;
  help?: string;
  optional?: boolean;
  /** Regular expression the value must match. */
  pattern?: string;
}

export interface PostRule {
  /** "an X post", used in messages. */
  label: string;
  formats: Format[];
  collab: boolean;
  firstComment: boolean;
  /** Longest caption, counted with tags and the link. */
  maxChars: number;
  /** Shorter limit when the post carries pictures (Telegram captions). */
  maxCharsWithMedia?: number;
  /** How many pictures one post can carry; extra pictures are left out. */
  maxImages: number;
  /** The video itself is uploaded. Otherwise its link goes into the text. */
  video: boolean;
  needs?: "media" | "image" | "video";
  /** The first line of the caption becomes the title. */
  title?: boolean;
  /** Settings the channel must have before it can post. */
  requires?: { setting: string; message: string }[];
}

export interface OAuth {
  provider: OAuthProviderId;
  scopes: string[];
}

export interface Platform {
  type: ChannelType;
  /** Brand name. */
  label: string;
  /** One connected thing: "Facebook page". */
  account: string;
  /** Heading for the group: "Facebook pages". */
  plural: string;
  /** Two-letter badge. */
  short: string;
  /** Badge colour. */
  color: string;
  /** SVG symbol id in the frontend sprite. */
  icon: string;
  group: "Chat and social" | "Video" | "Social" | "Professional and local" | "Community";
  help: string;
  chat: boolean;
  comments: boolean;
  post?: PostRule;
  /** telegram and web have their own connect routes; the rest use the fields or OAuth. */
  connect: "fields" | "telegram" | "web";
  fields: Field[];
  oauth?: OAuth;
  /** Where to get the keys or token. */
  docs?: string;
  /** What the platform's API does not allow, said plainly. */
  limits?: string;
}

/* ---------- OAuth providers: one app (client id and secret) can serve several platforms ---------- */
export type OAuthProviderId = "meta" | "google" | "x" | "linkedin" | "pinterest" | "reddit" | "threads" | "tumblr" | "tiktok";
export interface OAuthProvider {
  label: string;
  authUrl: string;
  tokenUrl: string;
  idEnv: string;
  secretEnv: string;
  scopeSep: string;
  pkce?: boolean;
  /** Send the client id and secret as HTTP Basic auth to the token URL. */
  basicAuth?: boolean;
  /** TikTok calls the client id "client_key". */
  clientIdParam?: string;
  extraAuth?: Record<string, string>;
  console: string;
}
export const OAUTH_PROVIDERS: Record<OAuthProviderId, OAuthProvider> = {
  meta: { label: "Meta (Facebook, Instagram)", authUrl: "https://www.facebook.com/{v}/dialog/oauth", tokenUrl: "https://graph.facebook.com/{v}/oauth/access_token", idEnv: "META_APP_ID", secretEnv: "META_APP_SECRET", scopeSep: ",", console: "https://developers.facebook.com/apps" },
  google: { label: "Google (YouTube, Business Profile)", authUrl: "https://accounts.google.com/o/oauth2/v2/auth", tokenUrl: "https://oauth2.googleapis.com/token", idEnv: "GOOGLE_CLIENT_ID", secretEnv: "GOOGLE_CLIENT_SECRET", scopeSep: " ", pkce: true, extraAuth: { access_type: "offline", prompt: "consent", include_granted_scopes: "true" }, console: "https://console.cloud.google.com/apis/credentials" },
  x: { label: "X", authUrl: "https://x.com/i/oauth2/authorize", tokenUrl: "https://api.x.com/2/oauth2/token", idEnv: "X_CLIENT_ID", secretEnv: "X_CLIENT_SECRET", scopeSep: " ", pkce: true, basicAuth: true, console: "https://developer.x.com/en/portal/dashboard" },
  linkedin: { label: "LinkedIn", authUrl: "https://www.linkedin.com/oauth/v2/authorization", tokenUrl: "https://www.linkedin.com/oauth/v2/accessToken", idEnv: "LINKEDIN_CLIENT_ID", secretEnv: "LINKEDIN_CLIENT_SECRET", scopeSep: " ", console: "https://www.linkedin.com/developers/apps" },
  pinterest: { label: "Pinterest", authUrl: "https://www.pinterest.com/oauth/", tokenUrl: "https://api.pinterest.com/v5/oauth/token", idEnv: "PINTEREST_APP_ID", secretEnv: "PINTEREST_APP_SECRET", scopeSep: ",", basicAuth: true, console: "https://developers.pinterest.com/apps/" },
  reddit: { label: "Reddit", authUrl: "https://www.reddit.com/api/v1/authorize", tokenUrl: "https://www.reddit.com/api/v1/access_token", idEnv: "REDDIT_CLIENT_ID", secretEnv: "REDDIT_CLIENT_SECRET", scopeSep: " ", basicAuth: true, extraAuth: { duration: "permanent" }, console: "https://www.reddit.com/prefs/apps" },
  threads: { label: "Threads", authUrl: "https://threads.net/oauth/authorize", tokenUrl: "https://graph.threads.net/oauth/access_token", idEnv: "THREADS_APP_ID", secretEnv: "THREADS_APP_SECRET", scopeSep: ",", console: "https://developers.facebook.com/apps" },
  tumblr: { label: "Tumblr", authUrl: "https://www.tumblr.com/oauth2/authorize", tokenUrl: "https://api.tumblr.com/v2/oauth2/token", idEnv: "TUMBLR_CLIENT_ID", secretEnv: "TUMBLR_CLIENT_SECRET", scopeSep: " ", console: "https://www.tumblr.com/oauth/apps" },
  tiktok: { label: "TikTok", authUrl: "https://www.tiktok.com/v2/auth/authorize/", tokenUrl: "https://open.tiktokapis.com/v2/oauth/token/", idEnv: "TIKTOK_CLIENT_KEY", secretEnv: "TIKTOK_CLIENT_SECRET", scopeSep: ",", clientIdParam: "client_key", console: "https://developers.tiktok.com/apps" },
};

const name = (placeholder: string, label = "Name shown in Dakghor"): Field => ({ key: "name", label, to: "name", placeholder, optional: true, help: "Leave empty to use the name from the platform." });
const token = (help: string, label = "Access token"): Field => ({ key: "accessToken", label, to: "token", help });

export const PLATFORMS: Platform[] = [
  {
    type: "MESSENGER", label: "Facebook", account: "Facebook page", plural: "Facebook pages", short: "f", color: "oklch(55% 0.16 255)", icon: "ch-messenger", group: "Chat and social",
    help: "Messenger chats, comments and posts for each page.", chat: true, comments: true, connect: "fields",
    post: { label: "a Facebook post", formats: ["post", "reel", "story"], collab: false, firstComment: true, maxChars: 63206, maxImages: 10, video: true },
    oauth: { provider: "meta", scopes: ["pages_show_list", "pages_manage_posts", "pages_read_engagement", "pages_manage_engagement", "pages_messaging", "pages_manage_metadata", "instagram_basic", "instagram_content_publish", "instagram_manage_comments", "instagram_manage_messages", "business_management"] },
    fields: [name("Page name"), { key: "externalId", label: "Page id", to: "externalId", placeholder: "1234567890", pattern: "^\\d{5,}$" }, token("A page access token with pages_manage_posts and pages_messaging.", "Page access token")],
    docs: "https://developers.facebook.com/docs/pages-api/getting-started", limits: "Facebook has no collab API: collab partners are tagged in the caption.",
  },
  {
    type: "INSTAGRAM", label: "Instagram", account: "Instagram account", plural: "Instagram accounts", short: "ig", color: "oklch(58% 0.2 350)", icon: "ch-instagram", group: "Chat and social",
    help: "DMs, comments, posts, reels, stories and collabs.", chat: true, comments: true, connect: "fields",
    post: { label: "an Instagram post", formats: ["post", "reel", "story"], collab: true, firstComment: true, maxChars: 2200, maxImages: 10, video: true, needs: "media" },
    oauth: { provider: "meta", scopes: ["pages_show_list", "instagram_basic", "instagram_content_publish", "instagram_manage_comments", "instagram_manage_messages", "pages_manage_metadata", "business_management"] },
    fields: [name("@yourshop"), { key: "externalId", label: "Instagram business account id", to: "externalId", placeholder: "17841400000000000", pattern: "^\\d{5,}$" }, token("The token of the Facebook page the account is linked to.")],
    docs: "https://developers.facebook.com/docs/instagram-platform/content-publishing",
  },
  {
    type: "WHATSAPP", label: "WhatsApp", account: "WhatsApp number", plural: "WhatsApp numbers", short: "wa", color: "oklch(60% 0.15 150)", icon: "ch-whatsapp", group: "Chat and social",
    help: "Each business number gets its own inbox filter.", chat: true, comments: false, connect: "fields",
    fields: [name("+880 17..."), { key: "externalId", label: "Phone number id", to: "externalId", placeholder: "From WhatsApp Manager", pattern: "^\\d{5,}$" }, token("A system user token with whatsapp_business_messaging.")],
    docs: "https://developers.facebook.com/docs/whatsapp/cloud-api/get-started", limits: "WhatsApp Channels have no API, so posts cannot go to a WhatsApp channel.",
  },
  {
    type: "TELEGRAM", label: "Telegram", account: "Telegram bot", plural: "Telegram bots", short: "tg", color: "oklch(62% 0.12 230)", icon: "ch-telegram", group: "Chat and social",
    help: "Chats with the bot, and posts to your Telegram channel.", chat: true, comments: false, connect: "telegram",
    post: { label: "a Telegram post", formats: ["post", "reel"], collab: false, firstComment: false, maxChars: 4096, maxCharsWithMedia: 1024, maxImages: 10, video: true, requires: [{ setting: "postChatId", message: "Set the Telegram channel to post to in Channels" }] },
    fields: [{ key: "botToken", label: "Bot token from @BotFather", to: "token", placeholder: "123456:ABC...", pattern: "^\\d+:[\\w\\-]+$" }],
    docs: "https://core.telegram.org/bots#how-do-i-create-a-bot",
  },
  {
    type: "WEB", label: "Website chat", account: "Website chat", plural: "Website chat", short: "web", color: "oklch(50% 0.02 80)", icon: "ch-web", group: "Chat and social",
    help: "The chat box on your own websites.", chat: true, comments: false, connect: "web",
    fields: [{ key: "name", label: "Website name", to: "name", placeholder: "shop.example.com" }],
  },
  {
    type: "TIKTOK", label: "TikTok", account: "TikTok account", plural: "TikTok accounts", short: "tt", color: "oklch(25% 0 0)", icon: "ch-tiktok", group: "Video",
    help: "Videos and photo posts.", chat: false, comments: false, connect: "fields",
    post: { label: "a TikTok post", formats: ["post", "reel"], collab: false, firstComment: false, maxChars: 2200, maxImages: 35, video: true, needs: "media" },
    oauth: { provider: "tiktok", scopes: ["user.info.basic", "video.publish", "video.upload"] },
    fields: [name("@yourshop"), { key: "externalId", label: "TikTok open id", to: "externalId" }, token("Needs TikTok's Content Posting API approved for your app.")],
    docs: "https://developers.tiktok.com/doc/content-posting-api-get-started", limits: "TikTok has no shop chat API. Until TikTok approves direct posting, posts wait in the creator's TikTok inbox to finish.",
  },
  {
    type: "YOUTUBE", label: "YouTube", account: "YouTube channel", plural: "YouTube channels", short: "yt", color: "oklch(55% 0.21 27)", icon: "ch-youtube", group: "Video",
    help: "Videos and Shorts, and answering or hiding comments.", chat: false, comments: true, connect: "fields",
    post: { label: "a YouTube video", formats: ["post", "reel"], collab: false, firstComment: true, maxChars: 5000, maxImages: 0, video: true, needs: "video", title: true },
    oauth: { provider: "google", scopes: ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.force-ssl", "https://www.googleapis.com/auth/youtube.readonly"] },
    fields: [name("Channel name"), { key: "externalId", label: "YouTube channel id", to: "externalId", placeholder: "UC..." }, token("Google access token with the YouTube upload scope.")],
    docs: "https://developers.google.com/youtube/v3/guides/uploading_a_video",
  },
  {
    type: "X", label: "X", account: "X account", plural: "X accounts", short: "X", color: "oklch(20% 0 0)", icon: "ch-x", group: "Social",
    help: "Posts with up to 4 pictures or a video, and replies.", chat: false, comments: false, connect: "fields",
    post: { label: "an X post", formats: ["post"], collab: false, firstComment: true, maxChars: 280, maxImages: 4, video: true },
    oauth: { provider: "x", scopes: ["tweet.read", "tweet.write", "users.read", "media.write", "offline.access"] },
    fields: [name("@yourshop"), token("An OAuth 2.0 user token. It lasts 2 hours, so use “Connect with X” for daily posting.", "User access token")],
    docs: "https://docs.x.com/x-api/posts/manage-tweets/introduction", limits: "Free X API plans allow only a few posts a month.",
  },
  {
    type: "THREADS", label: "Threads", account: "Threads profile", plural: "Threads profiles", short: "th", color: "oklch(30% 0 0)", icon: "ch-threads", group: "Social",
    help: "Text, picture, carousel and video posts, and replies.", chat: false, comments: false, connect: "fields",
    post: { label: "a Threads post", formats: ["post"], collab: false, firstComment: true, maxChars: 500, maxImages: 20, video: true },
    oauth: { provider: "threads", scopes: ["threads_basic", "threads_content_publish", "threads_manage_replies"] },
    fields: [name("@yourshop"), { key: "externalId", label: "Threads user id", to: "externalId", pattern: "^\\d{5,}$" }, token("A long-lived Threads token (60 days).")],
    docs: "https://developers.facebook.com/docs/threads/posts",
  },
  {
    type: "LINKEDIN", label: "LinkedIn", account: "LinkedIn profile or page", plural: "LinkedIn", short: "in", color: "oklch(48% 0.13 245)", icon: "ch-linkedin", group: "Professional and local",
    help: "Posts on your profile or company page, with pictures, a video or a link.", chat: false, comments: false, connect: "fields",
    post: { label: "a LinkedIn post", formats: ["post"], collab: false, firstComment: true, maxChars: 3000, maxImages: 20, video: true },
    oauth: { provider: "linkedin", scopes: ["openid", "profile", "w_member_social"] },
    fields: [name("Your name or company"), { key: "externalId", label: "Post as", to: "externalId", placeholder: "urn:li:person:… or urn:li:organization:…", pattern: "^urn:li:(person|organization):[\\w\\-]+$" }, token("A token with w_member_social (profile) or w_organization_social (company page).")],
    docs: "https://learn.microsoft.com/linkedin/marketing/community-management/shares/posts-api", limits: "Company pages need LinkedIn's Community Management API approved for your app.",
  },
  {
    type: "PINTEREST", label: "Pinterest", account: "Pinterest account", plural: "Pinterest", short: "P", color: "oklch(52% 0.2 25)", icon: "ch-pinterest", group: "Social",
    help: "Pins with a picture or a video, a title and a link to your shop.", chat: false, comments: false, connect: "fields",
    post: { label: "a Pin", formats: ["post", "reel"], collab: false, firstComment: false, maxChars: 500, maxImages: 1, video: true, needs: "media", title: true, requires: [{ setting: "boardId", message: "Pick the board to pin to in Channels" }] },
    oauth: { provider: "pinterest", scopes: ["boards:read", "pins:read", "pins:write", "user_accounts:read"] },
    fields: [name("yourshop"), token("A Pinterest token with pins:write and boards:read."), { key: "boardId", label: "Board", to: "setting", placeholder: "Board id, from the board list", help: "After connecting you can pick the board from a list." }],
    docs: "https://developers.pinterest.com/docs/api/v5/pins-create",
  },
  {
    type: "REDDIT", label: "Reddit", account: "Reddit account", plural: "Reddit", short: "r/", color: "oklch(62% 0.2 40)", icon: "ch-reddit", group: "Community",
    help: "Posts to your profile or a subreddit you may post in.", chat: false, comments: false, connect: "fields",
    post: { label: "a Reddit post", formats: ["post"], collab: false, firstComment: true, maxChars: 40000, maxImages: 1, video: false, title: true, requires: [{ setting: "subreddit", message: "Set the subreddit to post in" }] },
    oauth: { provider: "reddit", scopes: ["identity", "submit", "read"] },
    fields: [name("u/yourshop"), token("A Reddit token with the submit scope."), { key: "subreddit", label: "Subreddit", to: "setting", placeholder: "u_yourshop or a subreddit name", help: "Without r/. Your own profile is u_ and your username." }],
    docs: "https://www.reddit.com/dev/api/#POST_api_submit", limits: "Reddit communities have their own rules about selling; posts that break them get removed.",
  },
  {
    type: "BLUESKY", label: "Bluesky", account: "Bluesky account", plural: "Bluesky", short: "bs", color: "oklch(60% 0.15 245)", icon: "ch-bluesky", group: "Social",
    help: "Posts with up to 4 pictures or a link card, and replies.", chat: false, comments: false, connect: "fields",
    post: { label: "a Bluesky post", formats: ["post"], collab: false, firstComment: true, maxChars: 300, maxImages: 4, video: false },
    fields: [name("yourshop.bsky.social"), { key: "externalId", label: "Handle", to: "externalId", placeholder: "yourshop.bsky.social" }, { key: "appPassword", label: "App password", to: "secret", placeholder: "xxxx-xxxx-xxxx-xxxx", help: "Settings, Privacy and security, App passwords. Not your login password." }, { key: "pds", label: "Server", to: "setting", optional: true, placeholder: "https://bsky.social" }],
    docs: "https://docs.bsky.app/docs/advanced-guides/posts",
  },
  {
    type: "MASTODON", label: "Mastodon", account: "Mastodon account", plural: "Mastodon", short: "ma", color: "oklch(50% 0.17 285)", icon: "ch-mastodon", group: "Community",
    help: "Posts with pictures or a video on any Mastodon server.", chat: false, comments: false, connect: "fields",
    post: { label: "a Mastodon post", formats: ["post"], collab: false, firstComment: true, maxChars: 500, maxImages: 4, video: true },
    fields: [name("@yourshop@mastodon.social"), { key: "instance", label: "Server address", to: "setting", placeholder: "https://mastodon.social", pattern: "^https://" }, token("Preferences, Development, New application with write:statuses and write:media.")],
    docs: "https://docs.joinmastodon.org/methods/statuses/#create",
  },
  {
    type: "TUMBLR", label: "Tumblr", account: "Tumblr blog", plural: "Tumblr", short: "t", color: "oklch(35% 0.06 260)", icon: "ch-tumblr", group: "Community",
    help: "Text, picture and video posts on your blog.", chat: false, comments: false, connect: "fields",
    post: { label: "a Tumblr post", formats: ["post", "reel"], collab: false, firstComment: false, maxChars: 4096, maxImages: 10, video: true },
    oauth: { provider: "tumblr", scopes: ["basic", "write", "offline_access"] },
    fields: [name("yourshop"), { key: "externalId", label: "Blog name", to: "externalId", placeholder: "yourshop or yourshop.tumblr.com" }, token("An OAuth 2 token with the write scope.")],
    docs: "https://www.tumblr.com/docs/en/api/v2#posts---createreblog-a-post-neue-post-format",
  },
  {
    type: "GOOGLE_BUSINESS", label: "Google Business Profile", account: "Google business", plural: "Google Business Profile", short: "G", color: "oklch(55% 0.17 260)", icon: "ch-google", group: "Professional and local",
    help: "Updates and offers on Google Search and Maps.", chat: false, comments: false, connect: "fields",
    post: { label: "a Google update", formats: ["post"], collab: false, firstComment: false, maxChars: 1500, maxImages: 1, video: false },
    oauth: { provider: "google", scopes: ["https://www.googleapis.com/auth/business.manage"] },
    fields: [name("Shop name"), { key: "externalId", label: "Location", to: "externalId", placeholder: "accounts/123/locations/456", pattern: "^accounts/\\d+/locations/\\d+$" }, token("A Google token with the business.manage scope.")],
    docs: "https://developers.google.com/my-business/content/posts-data", limits: "Google needs Business Profile API access approved for your project.",
  },
  {
    type: "DISCORD", label: "Discord", account: "Discord channel", plural: "Discord", short: "dc", color: "oklch(55% 0.18 275)", icon: "ch-discord", group: "Community",
    help: "Announcements in a channel of your server.", chat: false, comments: false, connect: "fields",
    post: { label: "a Discord post", formats: ["post"], collab: false, firstComment: false, maxChars: 2000, maxImages: 10, video: false },
    fields: [name("#announcements"), { key: "webhookUrl", label: "Webhook link", to: "secret", placeholder: "https://discord.com/api/webhooks/…", pattern: "^https://(discord|discordapp)\\.com/api/webhooks/\\d+/[\\w\\-]+$", help: "Server settings, Integrations, Webhooks, New webhook, Copy webhook URL." }],
    docs: "https://support.discord.com/hc/en-us/articles/228383668",
  },
];

export const PLATFORM = Object.fromEntries(PLATFORMS.map((p) => [p.type, p])) as Record<ChannelType, Platform>;

/** Platforms that cannot be connected, and why: shown so nobody hunts for them. */
export const NOT_POSSIBLE = [
  { label: "WhatsApp Channels", why: "WhatsApp has no API for posting to channels. Chats on WhatsApp numbers work." },
  { label: "Facebook groups", why: "Meta closed group posting through its API in 2024." },
  { label: "Snapchat", why: "Snapchat's posting API is open only to a few partners." },
  { label: "Quora and Medium", why: "Neither gives new apps a posting API." },
];
