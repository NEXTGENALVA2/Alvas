const clean = (url: string) => url.replace(/\/+$/, "");

/** Where the backend runs. Set NEXT_PUBLIC_API_URL in .env.local. */
export const API_BASE = clean(process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000");
export const API_URL = `${API_BASE}/api/v1`;
/**
 * Uploads can go straight to the backend when the panel reaches it through a proxy with a small body limit
 * (Vercel). They carry the access token, so they do not need the cookie.
 */
export const UPLOAD_URL = process.env.NEXT_PUBLIC_UPLOAD_URL ? `${clean(process.env.NEXT_PUBLIC_UPLOAD_URL)}/api/v1` : API_URL;

/** The public address of this site, used for canonical links, the sitemap and share images. */
export const SITE_URL = clean(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000");
export const SITE_NAME = "Dakghor";
export const SITE_TAGLINE = "run your whole online shop from one place";
export const SITE_DESCRIPTION = "Messages, comments, orders, couriers, point of sale, your own website, ads and calls in one place. AI answers customers in Bangla and English, day and night.";

export const SHOW_DEMO_LOGIN = process.env.NEXT_PUBLIC_SHOW_DEMO_LOGIN === "true";

/**
 * Who runs this service, for the privacy policy, terms and data deletion pages.
 * Set these in the hosting (Vercel) settings; they are public on those pages anyway.
 */
export const LEGAL_NAME = process.env.NEXT_PUBLIC_LEGAL_NAME || SITE_NAME;
export const LEGAL_ADDRESS = process.env.NEXT_PUBLIC_LEGAL_ADDRESS || "Dhaka, Bangladesh";
export const CONTACT_EMAIL = process.env.NEXT_PUBLIC_CONTACT_EMAIL || "";
