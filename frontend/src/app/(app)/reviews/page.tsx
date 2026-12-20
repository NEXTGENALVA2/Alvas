import type { Metadata } from "next";
import { ReviewsScreen } from "@/features/reviews/reviews-screen";

export const metadata: Metadata = { title: "Reviews" };

export default function Page() {
  return <ReviewsScreen />;
}
