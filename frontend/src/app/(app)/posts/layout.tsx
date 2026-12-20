import type { Metadata } from "next";
import { PostsScreen } from "@/features/posts/posts-screen";

export const metadata: Metadata = { title: "Posts" };

/** The screen reads the chosen item from the address itself, so the list stays put while you move between them. */
export default function Layout({ children }: LayoutProps<"/posts">) {
  return (
    <>
      <PostsScreen />
      {children}
    </>
  );
}
