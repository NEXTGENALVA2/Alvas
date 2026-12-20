import type { Metadata } from "next";
import { OrderPanel } from "@/features/orders/order-panel";

export async function generateMetadata({ params }: PageProps<"/orders/[id]">): Promise<Metadata> {
  return { title: `Order ${(await params).id}` };
}

export default async function OrderPage({ params }: PageProps<"/orders/[id]">) {
  return <OrderPanel id={(await params).id} />;
}
