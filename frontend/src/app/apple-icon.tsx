import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%", alignItems: "center", justifyContent: "center", background: "#b23f31" }}>
        <svg width="120" height="120" viewBox="0 0 24 24" fill="none" stroke="#fffaf6" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
          <path d="M3 6h18v12H3z" />
          <path d="M3 6l9 7 9-7" />
        </svg>
      </div>
    ),
    size,
  );
}
