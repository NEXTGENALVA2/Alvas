import type { Metadata } from "next";
import { CallsScreen } from "@/features/calls/calls-screen";

export const metadata: Metadata = { title: "Call center" };

/** The screen reads the chosen item from the address itself, so the list stays put while you move between them. */
export default function Layout({ children }: LayoutProps<"/calls">) {
  return (
    <>
      <CallsScreen />
      {children}
    </>
  );
}
