import type { Metadata } from "next";
import { WebsiteScreen } from "@/features/website/website-screen";

export const metadata: Metadata = { title: "Website" };

export default function Page() {
  return <WebsiteScreen />;
}
