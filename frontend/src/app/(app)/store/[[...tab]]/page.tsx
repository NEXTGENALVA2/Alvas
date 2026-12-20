import type { Metadata } from "next";
import { StoreScreen } from "@/features/store/store-screen";

export const metadata: Metadata = { title: "Couriers and payments" };

export default async function Page({ params }: PageProps<"/store/[[...tab]]">) {
  const { tab } = await params;
  return <StoreScreen tab={tab?.[0]} />;
}
