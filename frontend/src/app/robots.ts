import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/config";

/** Pages behind the login also carry "noindex". They are not blocked here, because a blocked page's noindex is never read. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/" }, sitemap: `${SITE_URL}/sitemap.xml`, host: SITE_URL };
}
