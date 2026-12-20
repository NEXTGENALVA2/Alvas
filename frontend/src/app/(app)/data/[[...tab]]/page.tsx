import type { Metadata } from "next";
import { DataScreen } from "@/features/data/data-screen";

export const metadata: Metadata = { title: "Import and export" };

export default async function Page({ params }: PageProps<"/data/[[...tab]]">) {
  const { tab } = await params;
  return <DataScreen tab={tab?.[0]} />;
}
