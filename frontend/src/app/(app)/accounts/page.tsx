import type { Metadata } from "next";
import { AccountsScreen } from "@/features/books/accounts-screen";

export const metadata: Metadata = { title: "Monthly books" };

export default function Page() {
  return <AccountsScreen />;
}
