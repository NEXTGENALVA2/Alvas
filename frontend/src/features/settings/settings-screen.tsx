"use client";

import { Loaded } from "@/components/ui/loaded";
import { Page, PageHead } from "@/components/ui/page";
import { Tabs } from "@/components/ui/tabs";
import { useApi } from "@/lib/query";
import { useSession } from "@/lib/session";
import { AiVoice, type AiSettings } from "./ai-voice";
import { BusinessForm } from "./business-form";

export function SettingsScreen({ tab: asked }: { tab?: string }) {
  const tab = asked === "business" ? "business" : "voice";
  const editable = useSession().can("settings", "manage");
  const settings = useApi<AiSettings>("/ai/settings");
  return (
    <Page>
      <PageHead title={tab === "voice" ? "AI and brand voice" : "Your business"}>{tab === "voice" ? "How the AI talks to your customers, what it knows, and when it hands over to your team." : "The name customers see, and the country, currency and time zone the whole app uses."}</PageHead>
      <Tabs
        label="Settings"
        value={tab}
        items={[
          { key: "voice", label: "AI and brand voice", href: "/settings" },
          { key: "business", label: "Business", href: "/settings/business" },
        ]}
      />
      {tab === "voice" ? <Loaded query={settings}>{(s) => <AiVoice settings={s} editable={editable} />}</Loaded> : <BusinessForm editable={editable} />}
    </Page>
  );
}
