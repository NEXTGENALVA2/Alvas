import type { Metadata } from "next";
import { OutletsScreen } from "@/features/outlets/outlets-screen";

export const metadata: Metadata = { title: "Outlets and stock" };

export default async function Page({ params }: PageProps<"/outlets/[[...tab]]">) {
  const { tab } = await params;
  return <OutletsScreen tab={tab?.[0]} />;
}
