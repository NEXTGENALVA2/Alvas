import type { Metadata } from "next";
import { AuthCard } from "@/features/auth/auth-card";
import { SignupForm } from "@/features/auth/forms";

export const metadata: Metadata = {
  title: "Create your shop",
  description: "Start a shop on Dakghor: one inbox for every channel, AI replies in Bangla and English, orders, couriers, point of sale and your own website.",
  alternates: { canonical: "/signup" },
};

export default function SignupPage() {
  return (
    <AuthCard title="Create your shop" intro="It takes a minute. You can change everything later.">
      <SignupForm />
    </AuthCard>
  );
}
