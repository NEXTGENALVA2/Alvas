/** Import orders from another shop, and download the business's data. */
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { audit } from "../lib/audit.ts";
import { forbidden } from "../lib/errors.ts";
import { EXPORTS, backup, exportCsv, importOrders } from "../services/dataio.ts";

export default async function dataRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get("/export/backup", { onRequest: [app.member("ADMIN")], schema: { tags: ["data"] } }, async (req, reply) => {
    if (!req.ctx.perms.flags.seeProfit) throw forbidden("A full backup includes cost prices, which your login may not see");
    const data = await backup(req.ctx.workspaceId);
    await audit(req.ctx.workspaceId, req.ctx.userId, "data.backup", "Workspace", req.ctx.workspaceId);
    return reply.header("content-disposition", `attachment; filename="backup-${new Date().toISOString().slice(0, 10)}.json"`).type("application/json").send(JSON.stringify(data, null, 1));
  });

  r.get(
    "/export/:kind",
    { onRequest: [app.member()], schema: { tags: ["data"], params: z.object({ kind: z.string().transform((s) => s.replace(/\.csv$/, "")).pipe(z.enum(EXPORTS)) }), querystring: z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional() }) } },
    async (req, reply) => {
      const csv = await exportCsv(req.ctx.workspaceId, req.params.kind, { from: req.query.from, to: req.query.to, costs: req.ctx.perms.flags.seeProfit });
      await audit(req.ctx.workspaceId, req.ctx.userId, "data.export", req.params.kind, undefined, req.query);
      return reply.header("content-disposition", `attachment; filename="${req.params.kind}-${new Date().toISOString().slice(0, 10)}.csv"`).type("text/csv; charset=utf-8").send(csv);
    },
  );

  r.post(
    "/import/orders",
    {
      onRequest: [app.member("ADMIN")],
      schema: {
        tags: ["data"],
        body: z.object({
          csv: z.string().min(10).max(8_000_000),
          format: z.enum(["auto", "woocommerce", "shopify", "generic"]).default("auto"),
          /** Take the items out of stock at the default outlet (for orders not yet sent). */
          takeStock: z.boolean().default(false),
          /** Read the file and show what would be imported, without saving. */
          dryRun: z.boolean().default(false),
        }),
      },
    },
    async (req) => {
      const res = await importOrders(req.ctx.workspaceId, { ...req.body, actorId: req.ctx.userId });
      if (!req.body.dryRun) await audit(req.ctx.workspaceId, req.ctx.userId, "data.import.orders", "Order", undefined, { format: res.format, created: res.created });
      return res;
    },
  );
}
