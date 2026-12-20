import type { Metadata } from "next";
import { AutomationScreen } from "@/features/automation/automation-screen";

export const metadata: Metadata = { title: "Automation" };

/** The screen reads the chosen item from the address itself, so the list stays put while you move between them. */
export default function Layout({ children }: LayoutProps<"/automation">) {
  return (
    <>
      <AutomationScreen />
      {children}
    </>
  );
}
