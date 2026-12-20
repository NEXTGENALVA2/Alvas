import type { Metadata } from "next";
import { SettingsScreen } from "@/features/settings/settings-screen";

export const metadata: Metadata = { title: "Settings" };

export default async function Page({ params }: PageProps<"/settings/[[...tab]]">) {
  const { tab } = await params;
  return <SettingsScreen tab={tab?.[0]} />;
}
