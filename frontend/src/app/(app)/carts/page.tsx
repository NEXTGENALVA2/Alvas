import type { Metadata } from "next";
import { CartsScreen } from "@/features/carts/carts-screen";

export const metadata: Metadata = { title: "Abandoned carts" };

export default function Page() {
  return <CartsScreen />;
}
