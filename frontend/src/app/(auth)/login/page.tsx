import type { Metadata } from "next";
import { AuthCard } from "@/features/auth/auth-card";
import { LoginForm } from "@/features/auth/forms";

export const metadata: Metadata = {
  title: "Log in",
  description: "Log in to your shop on Dakghor.",
  alternates: { canonical: "/login" },
};

export default function LoginPage() {
  return (
    <AuthCard title="Welcome back" intro="Log in to your shop.">
      <LoginForm />
    </AuthCard>
  );
}
