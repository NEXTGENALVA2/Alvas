import type { Metadata } from "next";
import { AuthCard } from "@/features/auth/auth-card";
import { ForgotForm } from "@/features/auth/forms";

export const metadata: Metadata = { title: "Forgot password", robots: { index: false } };

export default function ForgotPage() {
  return (
    <AuthCard title="Forgot your password?" intro="Type your email and we'll send a link to set a new one.">
      <ForgotForm />
    </AuthCard>
  );
}
