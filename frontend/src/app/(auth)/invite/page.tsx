import type { Metadata } from "next";
import { AuthCard } from "@/features/auth/auth-card";
import { AcceptInvite } from "@/features/auth/forms";

export const metadata: Metadata = { title: "Join a shop", robots: { index: false }, referrer: "no-referrer" };

export default async function InvitePage({ searchParams }: PageProps<"/invite">) {
  const { token } = await searchParams;
  return (
    <AuthCard title="You're invited to a shop">
      <AcceptInvite token={typeof token === "string" ? token : ""} />
    </AuthCard>
  );
}
