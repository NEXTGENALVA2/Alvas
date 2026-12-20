"use client";

import { ColumnChart } from "@/components/charts/column-chart";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm";
import { Check, Field, Form, SelectField, TextField } from "@/components/ui/form";
import { Loaded } from "@/components/ui/loaded";
import { Facts, Kpis, Overline } from "@/components/ui/page";
import { api } from "@/lib/api";
import { money, num, pct } from "@/lib/format";
import { longDay } from "@/lib/period";
import { useAction, useApi } from "@/lib/query";
import { ColorField } from "./block-fields";
import { FONTS, type Site, type SiteStats, type Theme } from "./types";

/** Colours, letters and corners of the whole site. */
export function ThemeForm({ theme: t, onChange, onImport }: { theme: Theme; onChange: (theme: Theme) => void; onImport: () => void }) {
  return (
    <section className="grid gap-4">
      <p className="text-sm text-muted">These apply to every page, and to the published site as soon as they are saved.</p>
      <div className="grid grid-cols-2 gap-3">
        <ColorField label="Main colour" value={t.primary} onChange={(primary) => onChange({ ...t, primary })} />
        <ColorField label="Background" value={t.background} onChange={(background) => onChange({ ...t, background })} />
        <ColorField label="Text" value={t.text} onChange={(text) => onChange({ ...t, text })} />
      </div>
      <SelectField label="Letters" value={t.font} onChange={(e) => onChange({ ...t, font: e.target.value as Theme["font"] })} options={FONTS} />
      <Field label={`Corner roundness, ${t.radius} px`}>{(p) => <input {...p} type="range" min={0} max={28} value={t.radius} onChange={(e) => onChange({ ...t, radius: Number(e.target.value) })} className="h-8 w-full accent-ink-2" />}</Field>
      <div className="grid gap-2 border-t border-rule pt-4">
        <p className="text-sm text-muted">Seen a design you like? Take its colours and layout from a link or a screenshot.</p>
        <Button size="sm" variant="quiet" icon="i-globe" className="justify-self-start" onClick={onImport}>
          Import a design
        </Button>
      </div>
    </section>
  );
}

/** Name, address, chat buttons and tracking. */
export function SiteForm({ site, update }: { site: Site; update: (change: (s: Site) => Site) => void }) {
  const st = site.settings;
  // Blocks and colours on screen may be newer than the ones in the answer.
  const take = (next: Site) => update((s) => ({ ...next, theme: s.theme, pages: s.pages, unpublishedChanges: s.unpublishedChanges }));
  const save = useAction(
    (v: Record<string, string>) =>
      api.patch<Site>(`/sites/${site.id}`, {
        name: v.name,
        slug: v.slug.toLowerCase(),
        customDomain: v.domain.toLowerCase() || null,
        settings: { whatsapp: v.whatsapp.replace(/\D/g, ""), messenger: v.messenger, chatButton: v.chatButton === "on", chatWidget: v.chatWidget === "on", metaPixelId: v.pixel, gaId: v.ga, favicon: v.favicon },
      }),
    { done: "Saved." },
  );
  const offline = useAction(() => api.post<Site>(`/sites/${site.id}/unpublish`), { done: "The website is offline." });
  const freeAddress = site.customDomain ? null : site.url.slice(0, site.url.lastIndexOf("/") + 1);
  return (
    <Form key={site.slug} onSubmit={async (v) => {
      const next = await save.run(v);
      if (next) take(next);
    }}>
      <TextField label="Site name" name="name" required maxLength={80} defaultValue={site.name} />
      <TextField label="Free address" name="slug" required pattern="[a-z0-9][a-z0-9\-]{1,40}" title="Small letters, numbers and dashes" defaultValue={site.slug} help={freeAddress ? `${freeAddress}${site.slug}` : undefined} />
      <TextField label="Your own domain" name="domain" inputMode="url" defaultValue={site.customDomain ?? ""} placeholder="shop.example.com" help="Point a CNAME record of the domain at this server, then type it here." />
      <Overline as="h2" className="mt-3">
        Chat
      </Overline>
      <TextField label="WhatsApp number" name="whatsapp" type="tel" maxLength={30} defaultValue={st.whatsapp ?? ""} placeholder="8801XXXXXXXXX" />
      <TextField label="Messenger link" name="messenger" maxLength={200} defaultValue={st.messenger ?? ""} placeholder="https://m.me/yourpage" />
      <Check name="chatButton" defaultChecked={st.chatButton}>
        Show a floating chat button
      </Check>
      <Check name="chatWidget" defaultChecked={st.chatWidget} help="Messages land in your Inbox.">
        Live chat box
      </Check>
      <Overline as="h2" className="mt-3">
        Tracking and icon
      </Overline>
      <TextField label="Meta Pixel id" name="pixel" inputMode="numeric" pattern="\d{6,20}" title="Only digits" defaultValue={st.metaPixelId ?? ""} placeholder="123456789012345" />
      <TextField label="Google Analytics id" name="ga" pattern="G-[A-Za-z0-9]{4,15}" title="Looks like G-XXXXXXX" defaultValue={st.gaId ?? ""} placeholder="G-XXXXXXX" />
      <TextField label="Tab icon" name="favicon" inputMode="url" maxLength={500} defaultValue={st.favicon ?? ""} placeholder="https://…" help="A link to a small square picture." />
      <div className="mt-2 flex flex-wrap gap-2">
        <Button type="submit" size="sm" busy={save.busy}>
          Save
        </Button>
        {site.publishedAt && (
          <Button
            size="sm"
            variant="plain"
            className="text-error"
            busy={offline.busy}
            onClick={async () => {
              if (!(await confirmAction("Take the website offline?", { body: "Visitors see a \"coming soon\" page until you publish again.", action: "Take offline", danger: true }))) return;
              const next = await offline.run();
              if (next) take(next);
            }}
          >
            Take the site offline
          </Button>
        )}
      </div>
    </Form>
  );
}

const VIEWS = [{ key: "views", name: "Views" }];
export function Visitors({ site }: { site: Site }) {
  const stats = useApi<SiteStats>(`/sites/${site.id}/stats?days=30`);
  return (
    <Loaded query={stats}>
      {(s) => (
        <section className="grid gap-5">
          <h2 className="text-lg">Last 30 days</h2>
          <Kpis
            className="sm:grid-cols-2"
            items={[
              { label: "Views", value: num(s.views) },
              { label: "Orders", value: num(s.orders), note: money(s.salesPaisa) },
              { label: "Leads", value: num(s.leads) },
              { label: "Views that buy", value: pct(s.conversion * 100, 1) },
            ]}
          />
          {s.views > 0 && <ColumnChart title="Views per day" series={VIEWS} format={num} columns={s.days.map((d, i) => ({ key: d.day, title: longDay(d.day), label: i % 7 === 0 ? String(Number(d.day.slice(8))) : "", values: { views: d.views } }))} />}
          {s.pages.length > 0 && (
            <div className="grid gap-2">
              <Overline as="h3">Most viewed pages</Overline>
              <Facts items={s.pages.slice(0, 6).map((p) => [<span key="path" className="font-mono text-xs">{p.path}</span>, num(p.views)] as const)} />
            </div>
          )}
          {s.views === 0 && <p className="text-sm text-muted">{site.publishedAt ? "No visits yet. Share the address with your customers." : "Publish the site to start counting visits."}</p>}
        </section>
      )}
    </Loaded>
  );
}
