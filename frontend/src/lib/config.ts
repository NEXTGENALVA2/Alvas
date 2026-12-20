const clean = (url: string) => url.replace(/\/+$/, "");

/** Where the backend runs. Set NEXT_PUBLIC_API_URL in .env.local. */
export const API_BASE = clean(process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000");
export const API_URL = `${API_BASE}/api/v1`;

/** The public address of this site, used for canonical links, the sitemap and share images. */
export const SITE_URL = clean(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000");
export const SITE_NAME = "Dakghor";
export const SITE_TAGLINE = "run your whole online shop from one place";
export const SITE_DESCRIPTION = "Messages, comments, orders, couriers, point of sale, your own website, ads and calls in one place. AI answers customers in Bangla and English, day and night.";

export const SHOW_DEMO_LOGIN = process.env.NEXT_PUBLIC_SHOW_DEMO_LOGIN === "true";
