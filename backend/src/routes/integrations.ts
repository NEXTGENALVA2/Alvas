import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { audit } from "../lib/audit.ts";
import { KINDS, integrationView, listIntegrations, listProvidersFor, removeIntegration, upsertIntegration } from "../services/integrations.ts";

const KindParam = z.object({ kind: z.enum(["payment", "ads", "telephony"]) });

/**
 * Connected accounts for payment gateways, ad platforms and phone lines. Same shape for all three:
 * GET providers to build the form, PUT to connect or edit, DELETE to disconnect.
 */
export default async function integrationRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    "/integrations/:kind/providers",
    { onRequest: [app.member()], schema: { tags: ["integrations"], params: KindParam, querystring: z.object({ all: z.coerce.boolean().optional() }) } },
    async (req) => listProvidersFor(req.ctx.workspaceId, KINDS[req.params.kind], req.query.all),
  );

  r.get("/integrations/:kind", { onRequest: [app.member()], schema: { tags: ["integrations"], params: KindParam } }, async (req) => listIntegrations(req.ctx.workspaceId, KINDS[req.params.kind]));

  r.put(
    "/integrations/:kind/:provider",
    {
      onRequest: [app.member("ADMIN")],
      schema: {
        tags: ["integrations"],
        params: KindParam.extend({ provider: z.string().min(1) }),
        body: z.object({
          credentials: z.record(z.string(), z.string()).default({}).describe("Fields from GET providers. Leave a secret out to keep the saved one."),
          config: z
            .object({
              countries: z.array(z.string().regex(/^([A-Za-z]{2}|\*)$/)).optional().describe('Payments: customer countries that see this gateway, or ["*"]'),
              chargeCurrency: z.string().regex(/^[A-Za-z]{3}$/).optional(),
              rate: z.number().positive().optional().describe("1 shop-currency unit = rate charge-currency units"),
              numbers: z.array(z.string()).optional().describe("Telephony: the shop's numbers on this line"),
              greeting: z.string().max(300).optional(),
            })
            .partial()
            .optional(),
          label: z.string().max(80).nullish(),
          active: z.boolean().optional(),
          isDefault: z.boolean().optional(),
          priority: z.number().int().min(0).max(100).optional(),
        }),
      },
    },
    async (req) => {
      const cfg = req.body.config ? { ...req.body.config, ...(req.body.config.countries ? { countries: req.body.config.countries.map((c) => c.toUpperCase()) } : {}), ...(req.body.config.chargeCurrency ? { chargeCurrency: req.body.config.chargeCurrency.toUpperCase() } : {}) } : undefined;
      const row = await upsertIntegration(req.ctx.workspaceId, KINDS[req.params.kind], req.params.provider, { ...req.body, config: cfg });
      await audit(req.ctx.workspaceId, req.ctx.userId, "integration.connect", "Integration", row.id, { kind: row.kind, provider: row.provider });
      return integrationView(row);
    },
  );

  r.delete("/integrations/:kind/:provider", { onRequest: [app.member("ADMIN")], schema: { tags: ["integrations"], params: KindParam.extend({ provider: z.string().min(1) }) } }, async (req) => {
    const row = await removeIntegration(req.ctx.workspaceId, KINDS[req.params.kind], req.params.provider);
    await audit(req.ctx.workspaceId, req.ctx.userId, "integration.disconnect", "Integration", row.id, { kind: row.kind, provider: row.provider });
    return { ok: true };
  });
}
