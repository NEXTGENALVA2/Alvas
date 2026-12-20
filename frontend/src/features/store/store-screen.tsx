"use client";

import { useRouter } from "next/navigation";
import { Button, ButtonLink, IconButton } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { confirmAction } from "@/components/ui/confirm";
import { FieldRow, Form, SelectField, TextField } from "@/components/ui/form";
import { Loaded } from "@/components/ui/loaded";
import { Actions } from "@/components/ui/modal";
import { Card, Empty, Note, Page, PageHead } from "@/components/ui/page";
import { Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { currencySymbol } from "@/lib/format";
import { useUrlState } from "@/lib/hooks";
import { useAction, useApi } from "@/lib/query";
import { useSession } from "@/lib/session";
import { DeliveryCharges } from "./delivery-charges";

interface Provider {
  key: string;
  name: string;
  countries: string[];
  currencies?: string[];
  capabilities?: { cod: boolean; webhook: boolean };
  docsUrl?: string;
  credentials: { key: string; label: string; secret: boolean; required: boolean; help?: string; options?: string[] }[];
}
interface Account {
  provider: string;
  active: boolean;
  isDefault: boolean;
  credentials: Record<string, string | null>;
  config?: { countries?: string[]; chargeCurrency?: string; rate?: number; greeting?: string };
  webhookUrl?: string | null;
  webhooks?: Record<string, string> | null;
  lastError?: string | null;
}
type Kind = "couriers" | "payment" | "telephony" | "ads";

const TABS = [
  ["couriers", "Couriers"],
  ["delivery", "Delivery charges"],
  ["payment", "Payment gateways"],
  ["telephony", "Calling"],
  ["ads", "Ad accounts"],
] as const;
const HELP: Record<(typeof TABS)[number][0], string> = {
  couriers: "Connect every courier you use. Pick one when you book a pickup; the default is used by the AI. A courier without an API? Use “Other courier” and type its tracking number.",
  delivery: "What customers pay for delivery. The address decides the area: the first one with a matching word is used, otherwise the default.",
  payment: "Customers get a payment link and see the gateways for their country: SSLCommerz, bKash or aamarPay for Bangladesh, PayPal or Stripe for buyers abroad. Set a charge currency for gateways that can't take yours.",
  telephony: "Customer calls ring in this browser. Use the Demo line to try it, or connect Twilio with your own number.",
  ads: "Connect your ad accounts to see monthly spend and results on Ads manager, and to count ad spend in profit and loss.",
};
const baseOf = (kind: Kind) => (kind === "couriers" ? "/couriers" : `/integrations/${kind}`);

export function StoreScreen({ tab: asked }: { tab?: string }) {
  const tab = TABS.find(([k]) => k === asked)?.[0] ?? "couriers";
  return (
    <Page>
      <PageHead title="Couriers and payments">Connected accounts for delivery, payments, calls and ads. Keys are stored encrypted and never shown again.</PageHead>
      <Tabs label="Accounts" value={tab} items={TABS.map(([key, label]) => ({ key, label, href: `/store/${key}` }))} />
      <Note className="max-w-[80ch]">{HELP[tab]}</Note>
      {tab === "delivery" ? <DeliveryCharges /> : <Providers kind={tab} />}
    </Page>
  );
}

function Providers({ kind }: { kind: Kind }) {
  const url = useUrlState();
  const providers = useApi<Provider[]>(`${baseOf(kind)}/providers`, { staleTime: Infinity });
  const accounts = useApi<Account[]>(baseOf(kind));
  return (
    <Loaded query={providers}>
      {(list) =>
        list.length ? (
          <Loaded query={accounts}>
            {(connected) => (
              <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
                {list.map((p) => (
                  <ProviderCard key={p.key} kind={kind} provider={p} account={connected.find((a) => a.provider === p.key)} open={url.get("connect") === p.key} />
                ))}
              </div>
            )}
          </Loaded>
        ) : (
          <Empty title="Nothing for your country yet" />
        )
      }
    </Loaded>
  );
}

function ProviderCard({ kind, provider: p, account: a, open }: { kind: Kind; provider: Provider; account?: Account; open: boolean }) {
  const url = useUrlState();
  const { can } = useSession();
  const editable = can("settings", "manage");
  const path = `${baseOf(kind)}/${p.key}`;
  const roots = [kind === "couriers" ? "couriers" : "integrations", "calls"];
  const makeDefault = useAction(() => api.put(path, { credentials: {}, isDefault: true }), { refresh: roots, done: "Default changed." });
  const disconnect = useAction(() => api.del(path), { refresh: roots, done: `${p.name} disconnected.` });
  const hooks = a?.webhooks ? Object.entries(a.webhooks) : a?.webhookUrl ? [["status updates", a.webhookUrl] as const] : [];
  const about = [
    p.countries.includes("*") ? "Any country" : p.countries.join(", "),
    p.currencies && (p.currencies.includes("*") ? "any currency" : p.currencies.slice(0, 6).join(", ") + (p.currencies.length > 6 ? "…" : "")),
    p.capabilities && `${p.capabilities.cod ? "cash on delivery" : "prepaid only"}${p.capabilities.webhook ? ", live status" : ""}`,
  ].filter(Boolean);
  const countries = a?.config?.countries ?? p.countries;
  return (
    <Card as="article" className={open ? "shadow-lift" : undefined}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-base">{p.name}</h2>
          <p className="text-xs text-muted">{about.join(" · ")}</p>
        </div>
        {a && (
          <div className="flex flex-wrap gap-1">
            <Chip tone={a.active ? "ok" : "quiet"}>{a.active ? "Connected" : "Paused"}</Chip>
            {a.isDefault && <Chip tone="quiet">Default</Chip>}
            {a.lastError && (
              <Chip tone="warn" title={a.lastError}>
                Last sync failed
              </Chip>
            )}
          </div>
        )}
      </div>
      {open && editable ? (
        <ProviderForm kind={kind} provider={p} account={a} path={path} roots={roots} />
      ) : (
        editable && (
          <div className="flex flex-wrap gap-2">
            <ButtonLink size="sm" variant={a ? "quiet" : "ink"} scroll={false} href={url.href({ connect: p.key })}>
              {a ? "Edit" : "Connect"}
            </ButtonLink>
            {a && !a.isDefault && (
              <Button size="sm" variant="plain" busy={makeDefault.busy} onClick={() => makeDefault.run()}>
                Make default
              </Button>
            )}
            {a && (
              <Button size="sm" variant="plain" busy={disconnect.busy} onClick={async () => (await confirmAction(`Disconnect ${p.name}?`, { body: "The saved keys are deleted.", action: "Disconnect", danger: true })) && void disconnect.run()}>
                Disconnect
              </Button>
            )}
          </div>
        )
      )}
      {hooks.map(([name, address]) => (
        <div key={name} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 rounded-input bg-paper-2 py-1 pr-1 pl-3">
          <span className="min-w-0">
            <span className="block text-2xs text-muted">Webhook, {name}</span>
            <code className="block truncate text-xs" title={address}>
              {address}
            </code>
          </span>
          <IconButton icon="i-copy" size={14} label={`Copy the webhook address for ${name}`} onClick={() => void navigator.clipboard.writeText(address).then(() => toast("Copied."))} />
        </div>
      ))}
      {kind === "payment" && a && (
        <p className="text-xs text-muted">
          Shown to: {countries.includes("*") ? "every country" : countries.join(", ")}
          {a.config?.chargeCurrency && `, charged in ${a.config.chargeCurrency} at ${a.config.rate}`}
        </p>
      )}
    </Card>
  );
}

function ProviderForm({ kind, provider: p, account: a, path, roots }: { kind: Kind; provider: Provider; account?: Account; path: string; roots: string[] }) {
  const url = useUrlState();
  const router = useRouter();
  const { workspace } = useSession();
  const closed = url.href({ connect: null });
  const needsExchange = kind === "payment" && p.currencies && !p.currencies.includes("*") && !p.currencies.includes(workspace.currency);
  const save = useAction(
    async (v: Record<string, string>) => {
      const { _countries, _currency, _rate, _greeting, ...credentials } = v;
      const config = {
        ...(_countries !== undefined ? { countries: _countries.split(/[\s,]+/).filter(Boolean) } : {}),
        ...(_currency ? { chargeCurrency: _currency, rate: Number(_rate) || undefined } : {}),
        ...(_greeting !== undefined ? { greeting: _greeting } : {}),
      };
      return api.put(path, kind === "couriers" ? { credentials } : { credentials, config });
    },
    { refresh: roots, done: "Saved." },
  );
  const sync = useAction(() => api.post("/ads/sync"), { refresh: ["ads", "integrations"], done: "Ad numbers synced for the last 30 days." });
  return (
    <Form
      onSubmit={async (v) => {
        if ((await save.run(v)) === undefined) return;
        if (kind === "ads") void sync.run();
        router.replace(closed, { scroll: false });
      }}
    >
      {p.credentials.map((f) => {
        const label = (
          <>
            {f.label}
            {!f.required && <span className="font-normal text-muted"> (optional)</span>}
          </>
        );
        const saved = a?.credentials[f.key];
        return f.options ? (
          <SelectField key={f.key} label={label} name={f.key} help={f.help} defaultValue={saved ?? f.options[0]} options={f.options.map((o) => [o, o])} />
        ) : (
          <TextField
            key={f.key}
            label={label}
            name={f.key}
            help={f.help}
            required={f.required && !saved}
            type={f.secret ? "password" : "text"}
            autoComplete={f.secret ? "new-password" : "off"}
            placeholder={f.secret && saved ? "Saved. Type to replace." : undefined}
            defaultValue={f.secret ? "" : (saved ?? "")}
          />
        );
      })}
      {kind === "payment" && <TextField label="Show to customers in" name="_countries" required defaultValue={(a?.config?.countries ?? p.countries).join(", ")} placeholder="BD, or * for everyone" help="Country codes, comma separated. * means every country." />}
      {needsExchange && (
        <FieldRow>
          <TextField label="Charge in" name="_currency" required maxLength={3} pattern="[A-Za-z]{3}" defaultValue={a?.config?.chargeCurrency ?? "USD"} />
          <TextField label={`1 ${currencySymbol().trim()} =`} name="_rate" type="number" step="any" min="0" required defaultValue={a?.config?.rate ?? ""} placeholder="0.0082" help="Exchange rate you use" />
        </FieldRow>
      )}
      {kind === "telephony" && <TextField label="Greeting before ringing" name="_greeting" maxLength={300} defaultValue={a?.config?.greeting ?? ""} placeholder="Optional, e.g. Thanks for calling" />}
      <Actions>
        <Button type="submit" size="sm" busy={save.busy}>
          {a ? "Save" : "Connect"}
        </Button>
        <ButtonLink size="sm" variant="plain" scroll={false} href={closed}>
          Cancel
        </ButtonLink>
        {p.docsUrl && (
          <ButtonLink size="sm" variant="plain" icon="i-ext" href={p.docsUrl} target="_blank" rel="noopener">
            Where to get keys
          </ButtonLink>
        )}
      </Actions>
    </Form>
  );
}
