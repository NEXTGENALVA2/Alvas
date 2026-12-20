import type { Metadata } from "next";
import { LeadsScreen } from "@/features/leads/leads-screen";

export const metadata: Metadata = { title: "Leads" };

export default function Page() {
  return <LeadsScreen />;
}
