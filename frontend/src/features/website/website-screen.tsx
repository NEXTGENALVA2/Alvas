"use client";

import { Loaded } from "@/components/ui/loaded";
import { Empty, Page, PageHead } from "@/components/ui/page";
import { api } from "@/lib/api";
import { useUrlState } from "@/lib/hooks";
import { useAction, useApi, useCache } from "@/lib/query";
import { useSession } from "@/lib/session";
import { Builder } from "./builder";
import type { BuilderKit, Site, Theme } from "./types";

export function WebsiteScreen() {
  const { get } = useUrlState();
  const editable = useSession().can("website", "manage");
  const sites = useApi<Site[]>("/sites");
  const kit = useApi<BuilderKit>("/sites/blocks", { staleTime: Infinity });
  return (
    <Loaded page query={kit}>
      {(k) => (
        <Loaded page query={sites}>
          {([site]) => {
            if (!site) return <Templates kit={k} editable={editable} />;
            const page = site.pages.find((p) => p.id === get("page")) ?? site.pages.find((p) => p.path === "/") ?? site.pages[0];
            return <Builder key={`${site.id}-${page.id}`} site={site} page={page} kit={k} editable={editable} />;
          }}
        </Loaded>
      )}
    </Loaded>
  );
}

function Templates({ kit, editable }: { kit: BuilderKit; editable: boolean }) {
  const cache = useCache();
  const start = useAction((template: string) => api.post<Site>("/sites", { template }), { done: "Your website is ready to edit." });
  return (
    <Page>
      <PageHead title="Website">Build your own shop website: add blocks, change the words and colours, and publish. Products, prices and stock come from Inventory, and orders land in Orders.</PageHead>
      {editable ? (
        <section className="grid gap-4">
          <h2 className="text-lg">Pick a starting design</h2>
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {kit.templates.map((t) => (
              <li key={t.key}>
                <button
                  type="button"
                  disabled={start.busy}
                  aria-busy={start.busyOn(t.key)}
                  className="grid h-full w-full content-start gap-3 rounded-card bg-cotton p-3 text-left shadow-edge transition-shadow hover:shadow-lift disabled:opacity-60"
                  onClick={async () => {
                    const site = await start.run(t.key);
                    if (site) cache.put("/sites", [site]);
                  }}
                >
                  <Shot theme={t.theme} />
                  <span className="grid gap-0.5 px-1 pb-1">
                    <span className="font-medium">{t.name}</span>
                    <span className="text-sm text-muted">{t.description}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <Empty title="No website yet">An admin can start one here.</Empty>
      )}
    </Page>
  );
}

/** A tiny drawing of a page in the template's own colours. */
function Shot({ theme: t }: { theme: Theme }) {
  const round = Math.min(t.radius, 10);
  return (
    <span aria-hidden="true" className="grid aspect-[4/3] content-start gap-2.5 overflow-hidden rounded-input p-3 shadow-edge" style={{ background: t.background, color: t.text }}>
      <span className="flex items-center justify-between">
        <i className="h-2 w-10 rounded-full bg-current" />
        <i className="h-2 w-5 rounded-full bg-current opacity-30" />
      </span>
      <span className="grid gap-1.5 py-2">
        <i className="h-3 w-3/4 rounded-sm bg-current" />
        <i className="h-2 w-1/2 rounded-sm bg-current opacity-40" />
        <i className="mt-1 h-4 w-14" style={{ background: t.primary, borderRadius: round }} />
      </span>
      <span className="grid grid-cols-3 gap-2">
        {[0, 1, 2].map((i) => (
          <i key={i} className="aspect-square" style={{ background: `color-mix(in oklab, ${t.primary} ${18 + i * 14}%, ${t.background})`, borderRadius: round }} />
        ))}
      </span>
    </span>
  );
}
