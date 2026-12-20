import type { Metadata } from "next";
import { AuthCard } from "@/features/auth/auth-card";
import { ResetForm } from "@/features/auth/forms";

// The address holds a one-time token: never send it to another site.
export const metadata: Metadata = { title: "Set a new password", robots: { index: false }, referrer: "no-referrer" };

export default async function ResetPage({ searchParams }: PageProps<"/reset-password">) {
  const { token } = await searchParams;
  return (
    <AuthCard title="Set a new password">
      <ResetForm token={typeof token === "string" ? token : ""} />
    </AuthCard>
  );
}
