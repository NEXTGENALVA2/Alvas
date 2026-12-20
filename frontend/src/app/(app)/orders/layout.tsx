import type { Metadata } from "next";
import { OrdersScreen } from "@/features/orders/order-list";

export const metadata: Metadata = { title: "Orders" };

export default function OrdersLayout({ children }: LayoutProps<"/orders">) {
  return <OrdersScreen>{children}</OrdersScreen>;
}
