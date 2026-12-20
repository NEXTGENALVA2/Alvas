import type { Metadata } from "next";
import { InventoryScreen } from "@/features/inventory/inventory-screen";

export const metadata: Metadata = { title: "Inventory" };

/** The screen reads the chosen item from the address itself, so the list stays put while you move between them. */
export default function Layout({ children }: LayoutProps<"/inventory">) {
  return (
    <>
      <InventoryScreen />
      {children}
    </>
  );
}
