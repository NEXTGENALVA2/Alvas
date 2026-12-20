import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RefundsScreen, type RefundTab } from "@/features/orders/refunds-screen";

export const metadata: Metadata = { title: "Refunds and exchanges" };

const TABS: RefundTab[] = ["due", "paid", "exchanges"];

export default async function RefundsPage({ params }: PageProps<"/refunds/[[...tab]]">) {
  const tab = (await params).tab?.[0] ?? "due";
  const known = TABS.find((t) => t === tab);
  if (!known) notFound();
  return <RefundsScreen tab={known} />;
}
