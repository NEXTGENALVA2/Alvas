import type { Metadata } from "next";
import { InquiriesScreen } from "@/features/inquiries/inquiries-screen";

export const metadata: Metadata = { title: "Inquiries" };

/** The screen reads the chosen item from the address itself, so the list stays put while you move between them. */
export default function Layout({ children }: LayoutProps<"/inquiries">) {
  return (
    <>
      <InquiriesScreen />
      {children}
    </>
  );
}
