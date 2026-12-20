import type { Metadata } from "next";
import { TeamScreen } from "@/features/team/team-screen";

export const metadata: Metadata = { title: "Team and payroll" };

export default async function Page({ params }: PageProps<"/team/[[...tab]]">) {
  const { tab } = await params;
  return <TeamScreen tab={tab?.[0]} />;
}
