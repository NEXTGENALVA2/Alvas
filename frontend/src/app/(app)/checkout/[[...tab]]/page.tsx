import type { Metadata } from "next";
import { CheckoutScreen } from "@/features/checkout/checkout-screen";

export const metadata: Metadata = { title: "Checkout and blocking" };

export default async function Page({ params }: PageProps<"/checkout/[[...tab]]">) {
  const { tab } = await params;
  return <CheckoutScreen tab={tab?.[0]} />;
}
