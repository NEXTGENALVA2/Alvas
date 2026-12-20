import type { Metadata } from "next";
import { ReportsScreen } from "@/features/books/reports-screen";

export const metadata: Metadata = { title: "Profit and loss" };

export default async function Page({ params }: PageProps<"/reports/[[...tab]]">) {
  const { tab } = await params;
  return <ReportsScreen tab={tab?.[0]} />;
}
