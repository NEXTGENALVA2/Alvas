import type { Metadata } from "next";
import { InboxScreen } from "@/features/inbox/inbox-screen";

export const metadata: Metadata = { title: "Messages" };

export default function MessagesLayout({ children }: LayoutProps<"/messages">) {
  return <InboxScreen>{children}</InboxScreen>;
}
