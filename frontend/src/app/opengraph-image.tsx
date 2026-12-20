import { ImageResponse } from "next/og";
import { SITE_NAME } from "@/lib/config";

/** The picture shown when someone shares a link to the site. */
export const alt = `${SITE_NAME}: every message, order and delivery, in one place`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: "100%", height: "100%", padding: 80, background: "#f8f4f1", color: "#201916" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 20, fontSize: 44, fontWeight: 600 }}>
          <div style={{ width: 56, height: 56, borderRadius: 15, background: "#b23f31" }} />
          {SITE_NAME}
        </div>
        <div style={{ display: "flex", fontSize: 84, lineHeight: 1.08, letterSpacing: -3, maxWidth: 940 }}>Every message, order and delivery, in one place.</div>
        <div style={{ display: "flex", gap: 16, fontSize: 28 }}>
          {["AI inbox", "Orders", "Couriers", "Point of sale", "Website", "Ads"].map((t) => (
            <div key={t} style={{ display: "flex", padding: "10px 22px", borderRadius: 99, background: "#ffffff", border: "1px solid #d8cfc9" }}>
              {t}
            </div>
          ))}
        </div>
      </div>
    ),
    size,
  );
}
