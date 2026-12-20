import type { Metadata } from "next";
import { UsersScreen } from "@/features/users/users-screen";

export const metadata: Metadata = { title: "Users and permissions" };

/** The screen reads the chosen item from the address itself, so the list stays put while you move between them. */
export default function Layout({ children }: LayoutProps<"/users">) {
  return (
    <>
      <UsersScreen />
      {children}
    </>
  );
}
