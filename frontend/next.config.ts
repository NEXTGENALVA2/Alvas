import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // The call center uses the microphone; nothing needs the camera or location.
  { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=(self)" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Docker builds set NEXT_OUTPUT=standalone for a small server image; a normal build on Windows stays as it is.
  ...(process.env.NEXT_OUTPUT === "standalone" ? { output: "standalone" as const } : {}),
  // The repo holds more than one app, so say where this one starts.
  turbopack: { root: import.meta.dirname },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  // Hosted apart from the backend (Vercel + Render): the panel forwards API calls, so the sign-in cookie stays first-party.
  async rewrites() {
    const target = process.env.API_PROXY_TARGET?.replace(/\/+$/, "");
    return target ? ["/api/:path*", "/files/:path*", "/widget.js"].map((source) => ({ source, destination: `${target}${source}` })) : [];
  },
  async redirects() {
    return [{ source: "/app", destination: "/start", permanent: false }];
  },
};

export default nextConfig;
