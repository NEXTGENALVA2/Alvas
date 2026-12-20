import type { Metadata } from "next";
import { CommentsScreen } from "@/features/comments/comments-screen";

export const metadata: Metadata = { title: "Comments" };

export default function Page() {
  return <CommentsScreen />;
}
