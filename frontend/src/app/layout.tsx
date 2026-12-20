import type { Metadata, Viewport } from "next";
import { Geist_Mono, Hanken_Grotesk, Hind_Siliguri } from "next/font/google";
import type { ReactNode } from "react";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TAGLINE, SITE_URL } from "@/lib/config";
import "./globals.css";

// Downloaded when the site is built and served from our own address, so no visitor data goes to Google.
const hanken = Hanken_Grotesk({ subsets: ["latin"], variable: "--font-hanken", display: "swap" });
const bangla = Hind_Siliguri({ subsets: ["bengali"], weight: ["400", "500", "600"], variable: "--font-bangla", display: "swap", preload: false });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap", preload: false });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `${SITE_NAME}: ${SITE_TAGLINE}`, template: `%s · ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  openGraph: { type: "website", siteName: SITE_NAME, locale: "en_US", alternateLocale: ["bn_BD"] },
  twitter: { card: "summary_large_image" },
  // Phone numbers in the app have their own call buttons.
  formatDetection: { telephone: false },
};

export const viewport: Viewport = { themeColor: "#f8f4f1", colorScheme: "light" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${hanken.variable} ${bangla.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
