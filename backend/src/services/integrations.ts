import { prisma } from "../lib/prisma.ts";
import { badRequest, notFound } from "../lib/errors.ts";
import { decryptJson, encryptJson } from "../lib/crypto.ts";
import { env } from "../config/env.ts";
import { cleanCredentials, describe, maskCredentials, servesCountry, type BaseProvider, type Credentials } from "../integrations/common.ts";
import { gateways } from "../payments/registry.ts";
import { adPlatforms } from "../ads/registry.ts";
import { phoneProviders } from "../telephony/registry.ts";
import type { Integration, IntegrationKind } from "../generated/prisma/client.ts";

/** One place for every kind of connected account: payment gateways, ad accounts, phone lines. */
export const KINDS = { payment: "PAYMENT", ads: "ADS", telephony: "TELEPHONY" } as const satisfies Record<string, IntegrationKind>;
export type KindParam = keyof typeof KINDS;

export function registryFor(kind: IntegrationKind) {
  return kind === "PAYMENT" ? gateways : kind === "ADS" ? adPlatforms : phoneProviders;
}

export function providerOf(i: Pick<Integration, "kind" | "provider">): BaseProvider {
  return registryFor(i.kind).get(i.provider);
}

export const credsOf = (i: Pick<Integration, "credentialsEnc">) => decryptJson<Credentials>(i.credentialsEnc);

const base = () => env.PUBLIC_URL.replace(/\/$/, "");

/** Webhook addresses the shop owner pastes into the provider's dashboard. */
function webhooksFor(i: Integration) {
  if (i.kind !== "TELEPHONY" || i.provider === "demo") return null;
  const b = `${base()}/api/v1/webhooks/voice/${i.id}`;
  return { incoming: `${b}/incoming`, outgoing: `${b}/outgoing`, status: `${b}/status` };
}

export function integrationView(i: Integration) {
  const p = providerOf(i);
  return {
    id: i.id,
    kind: i.kind,
    provider: p.key,
    name: p.name,
    label: i.label,
    active: i.active,
    isDefault: i.isDefault,
    priority: i.priority,
    config: i.config,
    credentials: maskCredentials(p, credsOf(i)),
    webhooks: webhooksFor(i),
    lastSyncAt: i.lastSyncAt,
    lastError: i.lastError,
    createdAt: i.createdAt,
  };
}

export async function listProvidersFor(workspaceId: string, kind: IntegrationKind, all = false) {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { country: true } });
  const reg = registryFor(kind);
  return (all ? reg.all : reg.list(ws.country)).map((p) => ({ ...describe(p), ...("currencies" in p ? { currencies: (p as any).currencies } : {}) }));
}

export async function listIntegrations(workspaceId: string, kind: IntegrationKind) {
  const rows = await prisma.integration.findMany({ where: { workspaceId, kind }, orderBy: [{ isDefault: "desc" }, { priority: "asc" }, { createdAt: "asc" }] });
  return rows.filter((r) => registryFor(kind).has(r.provider)).map(integrationView);
}

export interface UpsertIntegration {
  credentials: Record<string, string>;
  config?: Record<string, unknown>;
  label?: string | null;
  active?: boolean;
  isDefault?: boolean;
  priority?: number;
}

export async function upsertIntegration(workspaceId: string, kind: IntegrationKind, providerKey: string, body: UpsertIntegration) {
  const p = registryFor(kind).get(providerKey);
  // Payment gateways and phone lines can serve customers anywhere, but a gateway account has to belong
  // to the shop's country for local ones (bKash needs a Bangladeshi merchant).
  if (kind === "PAYMENT") {
    const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { country: true } });
    if (!servesCountry(p, ws.country)) throw badRequest(`${p.name} works for shops in ${p.countries.join(", ")} only`);
  }
  const existing = await prisma.integration.findUnique({ where: { workspaceId_kind_provider: { workspaceId, kind, provider: p.key } } });
  // Keep saved secrets for fields the form left empty, so editing one field doesn't wipe the rest.
  const merged = { ...(existing ? credsOf(existing) : {}), ...Object.fromEntries(Object.entries(body.credentials).filter(([, v]) => v !== "")) };
  const creds = cleanCredentials(p, merged);
  const others = await prisma.integration.count({ where: { workspaceId, kind, provider: { not: p.key } } });
  const isDefault = body.isDefault ?? (existing ? existing.isDefault : others === 0);
  const config = { ...((existing?.config as object) ?? {}), ...(body.config ?? {}) };
  const row = await prisma.$transaction(async (tx) => {
    if (isDefault) await tx.integration.updateMany({ where: { workspaceId, kind, provider: { not: p.key } }, data: { isDefault: false } });
    const data = { credentialsEnc: encryptJson(creds), config: config as any, label: body.label ?? existing?.label ?? null, active: body.active ?? existing?.active ?? true, isDefault, priority: body.priority ?? existing?.priority ?? 0 };
    return tx.integration.upsert({ where: { workspaceId_kind_provider: { workspaceId, kind, provider: p.key } }, create: { workspaceId, kind, provider: p.key, ...data }, update: { ...data, lastError: null } });
  });
  return row;
}

export async function removeIntegration(workspaceId: string, kind: IntegrationKind, providerKey: string) {
  const row = await prisma.integration.findUnique({ where: { workspaceId_kind_provider: { workspaceId, kind, provider: providerKey.toLowerCase() } } });
  if (!row) throw notFound("Connected account");
  await prisma.integration.delete({ where: { id: row.id } });
  if (row.isDefault) {
    const next = await prisma.integration.findFirst({ where: { workspaceId, kind, active: true }, orderBy: { createdAt: "asc" } });
    if (next) await prisma.integration.update({ where: { id: next.id }, data: { isDefault: true } });
  }
  return row;
}

export async function defaultIntegration(workspaceId: string, kind: IntegrationKind) {
  return prisma.integration.findFirst({ where: { workspaceId, kind, active: true }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] });
}
