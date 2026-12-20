import type { Metadata } from "next";
import { AdsScreen } from "@/features/ads/ads-screen";

export const metadata: Metadata = { title: "Ads manager" };

export default function Page() {
  return <AdsScreen />;
}
