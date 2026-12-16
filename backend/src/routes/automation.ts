import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { notFound, badRequest } from "../lib/errors.ts";
import { IdParam } from "./_shared.ts";
import { PLATFORMS } from "../channels/platforms.ts";
import type { ChannelType } from "../generated/prisma/enums.ts";

/** Rules run on chats and comments, so only platforms that have them. */
const AUTOMATION_CHANNELS = PLATFORMS.filter((p) => p.chat || p.comments).map((p) => p.type) as [ChannelType, ...ChannelType[]];
import { ActionZ, ConfigZ, ORDER_STATUSES, RULE_TEMPLATES, TRIGGERS, VARIABLES, dryRun, serializeRule } from "../services/automation.ts";

const RuleBody = z.object({
  name: z.string().min(1).max(80),
  trigger: z.enum(TRIGGERS).default("message"),
  match: z.enum(["any", "all", "exact"]).default("any"),
  keywords: z.array(z.string().trim().min(1).max(60)).max(40).default([]),
  channels: z.array(z.enum(AUTOMATION_CHANNELS)).default([]),
  config: ConfigZ,
  actions: z.array(ActionZ).min(1, "Add at least one action").max(10),
  stopAi: z.boolean().default(true),
  enabled: z.boolean().default(true),
});
// No defaults on PATCH: a partial update must not reset fields it does not mention.
const RulePatch = z.object({
  name: z.string().min(1).max(80).optional(),
  trigger: z.enum(TRIGGERS).optional(),
  match: z.enum(["any", "all", "exact"]).optional(),
  keywords: z.array(z.string().trim().min(1).max(60)).max(40).optional(),
  channels: z.array(z.enum(AUTOMATION_CHANNELS)).optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  actions: z.array(ActionZ).min(1).max(10).optional(),
  stopAi: z.boolean().optional(),
  enabled: z.boolean().optional(),
});

function checkRule(b: { trigger?: string; keywords?: string[]; actions?: { type: string; text?: string; tag?: string }[]; config?: any }) {
  for (const a of b.actions ?? []) {
    if (["reply", "comment_reply", "private_reply"].includes(a.type) && !a.text?.trim()) throw badRequest("A reply action needs the text to send");
    if (a.type === "tag" && !a.tag?.trim()) throw badRequest("A tag action needs a tag name");
  }
  if (b.trigger === "order_status" && !(b.config?.statuses ?? []).length) throw badRequest("Pick at least one order status");
  if (b.trigger && b.trigger !== "comment" && b.actions?.some((a) => ["comment_reply", "private_reply", "hide_comment"].includes(a.type))) throw badRequest("Comment actions only work with the comment trigger");
}

export default async function automationRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get("/automation/rules", { onRequest: [app.member()], schema: { tags: ["automation"] } }, async (req) => {
    const rows = await prisma.automationRule.findMany({ where: { workspaceId: req.ctx.workspaceId }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
    return rows.map(serializeRule);
  });

  r.get("/automation/meta", { onRequest: [app.member()], schema: { tags: ["automation"] } }, async (req) => {
    const [ws, since] = [await prisma.workspace.findUniqueOrThrow({ where: { id: req.ctx.workspaceId }, select: { timezone: true } }), new Date(Date.now() - 7 * 86400_000)];
    const [runs7d, failed7d] = await Promise.all([
      prisma.automationRun.count({ where: { workspaceId: req.ctx.workspaceId, createdAt: { gte: since }, ok: true } }),
      prisma.automationRun.count({ where: { workspaceId: req.ctx.workspaceId, createdAt: { gte: since }, ok: false } }),
    ]);
    return { triggers: TRIGGERS, statuses: ORDER_STATUSES, variables: VARIABLES, templates: RULE_TEMPLATES, timezone: ws.timezone, runs7d, failed7d };
  });

  r.post("/automation/rules", { onRequest: [app.member("ADMIN")], schema: { tags: ["automation"], body: RuleBody } }, async (req, reply) => {
    checkRule(req.body);
    const last = await prisma.automationRule.findFirst({ where: { workspaceId: req.ctx.workspaceId }, orderBy: { position: "desc" } });
    const row = await prisma.automationRule.create({ data: { ...req.body, config: req.body.config as any, actions: req.body.actions as any, workspaceId: req.ctx.workspaceId, position: (last?.position ?? -1) + 1 } });
    return reply.code(201).send(serializeRule(row));
  });

  r.post("/automation/rules/from-template", { onRequest: [app.member("ADMIN")], schema: { tags: ["automation"], body: z.object({ key: z.string() }) } }, async (req, reply) => {
    const t = RULE_TEMPLATES.find((x) => x.key === req.body.key);
    if (!t) throw notFound("Template");
    const last = await prisma.automationRule.findFirst({ where: { workspaceId: req.ctx.workspaceId }, orderBy: { position: "desc" } });
    const { rule } = t;
    const row = await prisma.automationRule.create({
      data: { workspaceId: req.ctx.workspaceId, name: rule.name, trigger: rule.trigger, match: rule.match ?? "any", keywords: rule.keywords ?? [], config: (rule.config ?? {}) as any, actions: rule.actions as any, stopAi: rule.stopAi ?? true, position: (last?.position ?? -1) + 1 },
    });
    return reply.code(201).send(serializeRule(row));
  });

  r.patch("/automation/rules/:id", { onRequest: [app.member("ADMIN")], schema: { tags: ["automation"], params: IdParam, body: RulePatch } }, async (req) => {
    const cur = await prisma.automationRule.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!cur) throw notFound("Rule");
    const b = req.body;
    const config = b.config ? ConfigZ.parse(b.config) : undefined;
    checkRule({ trigger: b.trigger ?? cur.trigger, actions: b.actions ?? (serializeRule(cur).actions as any), config: config ?? cur.config });
    const row = await prisma.automationRule.update({
      where: { id: cur.id },
      // Saving actions retires the old one-reply columns.
      data: { ...b, config: config as any, actions: b.actions as any, ...(b.actions ? { replyText: null, addTag: null, handoff: false } : {}) },
    });
    return serializeRule(row);
  });

  r.post("/automation/rules/reorder", { onRequest: [app.member("ADMIN")], schema: { tags: ["automation"], body: z.object({ ids: z.array(z.string()).max(200) }) } }, async (req) => {
    const ws = req.ctx.workspaceId;
    await prisma.$transaction(req.body.ids.map((id, i) => prisma.automationRule.updateMany({ where: { id, workspaceId: ws }, data: { position: i } })));
    return { ok: true };
  });

  r.delete("/automation/rules/:id", { onRequest: [app.member("ADMIN")], schema: { tags: ["automation"], params: IdParam } }, async (req) => {
    const res = await prisma.automationRule.deleteMany({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!res.count) throw notFound("Rule");
    return { ok: true };
  });

  r.get(
    "/automation/runs",
    { onRequest: [app.member()], schema: { tags: ["automation"], querystring: z.object({ ruleId: z.string().optional(), limit: z.coerce.number().min(1).max(200).default(60) }) } },
    async (req) => {
      const rows = await prisma.automationRun.findMany({ where: { workspaceId: req.ctx.workspaceId, ...(req.query.ruleId ? { ruleId: req.query.ruleId } : {}) }, orderBy: { createdAt: "desc" }, take: req.query.limit, include: { rule: { select: { name: true } } } });
      return rows.map((x) => ({ id: x.id, ruleId: x.ruleId, ruleName: x.rule.name, trigger: x.trigger, subject: x.subject, conversationId: x.conversationId, orderId: x.orderId, commentId: x.commentId, ok: x.ok, detail: x.detail, at: x.createdAt }));
    },
  );

  r.post(
    "/automation/test",
    {
      onRequest: [app.member()],
      schema: {
        tags: ["automation"],
        body: z.object({ trigger: z.enum(TRIGGERS), text: z.string().max(500).optional(), channel: z.string().optional(), status: z.enum(ORDER_STATUSES).optional(), isNew: z.boolean().optional(), at: z.coerce.date().optional() }),
      },
    },
    async (req) => dryRun(req.ctx.workspaceId, req.body),
  );
}
