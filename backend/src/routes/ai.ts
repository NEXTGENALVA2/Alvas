import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { badRequest, notFound } from "../lib/errors.ts";
import { enqueue } from "../lib/queue.ts";
import { audit } from "../lib/audit.ts";
import { addUsage, creditsLeft, currentPeriod } from "../lib/usage.ts";
import { env } from "../config/env.ts";
import { ai } from "../ai/provider.ts";
import { loadCatalog, loadSettings, loadZones } from "../ai/context.ts";
import { searchKnowledge } from "../ai/knowledge.ts";
import { findUnknownAmounts } from "../ai/guardrails.ts";
import { IdParam } from "./_shared.ts";

const SettingsBody = z.object({
  mode: z.enum(["AUTO", "APPROVAL", "OFF"]),
  tone: z.enum(["FRIENDLY", "PLAIN", "FORMAL"]),
  languages: z.array(z.enum(["bn", "en", "bn-Latn"])).min(1),
  signOff: z.string().max(80).nullable(),
  handoffOnComplaint: z.boolean(),
  handoffOnDiscount: z.boolean(),
  handoffOnRefund: z.boolean(),
  handoffWhenUnsure: z.boolean(),
  autoHideSpam: z.boolean(),
  wordsToAvoid: z.array(z.string()),
  extraInstructions: z.string().max(2000).nullable(),
  monthlyCreditLimit: z.number().int().min(0),
});

export default async function aiRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get("/ai/settings", { onRequest: [app.member()], schema: { tags: ["ai"] } }, async (req) => ({ ...(await loadSettings(req.ctx.workspaceId)), provider: ai.name, model: env.AI_PROVIDER === "claude" ? env.AI_MODEL : "mock" }));

  r.patch("/ai/settings", { onRequest: [app.member("ADMIN")], schema: { tags: ["ai"], body: SettingsBody.partial() } }, async (req) => {
    await loadSettings(req.ctx.workspaceId);
    const s = await prisma.aiSettings.update({ where: { workspaceId: req.ctx.workspaceId }, data: req.body });
    await audit(req.ctx.workspaceId, req.ctx.userId, "ai.settings", "AiSettings", s.id, req.body);
    return s;
  });

  // ---- knowledge ----
  r.get("/ai/knowledge", { onRequest: [app.member()], schema: { tags: ["ai"] } }, async (req) => {
    const rows = await prisma.knowledgeSource.findMany({ where: { workspaceId: req.ctx.workspaceId }, orderBy: { createdAt: "asc" }, include: { _count: { select: { chunks: true } } } });
    const products = await prisma.product.count({ where: { workspaceId: req.ctx.workspaceId, active: true } });
    return [
      { id: "catalog", title: "Product catalog", type: "CATALOG", status: "SYNCED", updatedAt: null, detail: `${products} products, live from Store` },
      ...rows.filter((k) => k.type !== "CATALOG").map((k) => ({ id: k.id, title: k.title, type: k.type, url: k.url, status: k.status, error: k.error, chunks: k._count.chunks, updatedAt: k.updatedAt })),
    ];
  });

  r.post(
    "/ai/knowledge",
    {
      onRequest: [app.member("ADMIN")],
      schema: { tags: ["ai"], body: z.discriminatedUnion("type", [z.object({ type: z.literal("TEXT"), title: z.string().min(1), content: z.string().min(1).max(200_000) }), z.object({ type: z.literal("WEBSITE"), title: z.string().min(1), url: z.string().url() })]) },
    },
    async (req, reply) => {
      const b = req.body;
      const src = await prisma.knowledgeSource.create({
        data: { workspaceId: req.ctx.workspaceId, type: b.type, title: b.title, content: b.type === "TEXT" ? b.content : null, url: b.type === "WEBSITE" ? b.url : null },
      });
      await enqueue("knowledge", { sourceId: src.id });
      return reply.code(201).send(src);
    },
  );

  /** File upload: .txt, .md, .csv, .json (read as text). PDFs: extract text in the frontend or add a PDF parser here. */
  r.post("/ai/knowledge/upload", { onRequest: [app.member("ADMIN")], schema: { tags: ["ai"] } }, async (req, reply) => {
    const file = await req.file();
    if (!file) throw badRequest("Attach a file");
    if (!/\.(txt|md|csv|json)$/i.test(file.filename)) throw badRequest("Upload a .txt, .md, .csv or .json file");
    const content = (await file.toBuffer()).toString("utf8");
    const src = await prisma.knowledgeSource.create({ data: { workspaceId: req.ctx.workspaceId, type: "FILE", title: file.filename, content } });
    await enqueue("knowledge", { sourceId: src.id });
    return reply.code(201).send(src);
  });

  r.post("/ai/knowledge/:id/reindex", { onRequest: [app.member("ADMIN")], schema: { tags: ["ai"], params: IdParam } }, async (req) => {
    const src = await prisma.knowledgeSource.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!src) throw notFound("Knowledge source");
    await enqueue("knowledge", { sourceId: src.id });
    return { ok: true };
  });

  r.delete("/ai/knowledge/:id", { onRequest: [app.member("ADMIN")], schema: { tags: ["ai"], params: IdParam } }, async (req) => {
    const res = await prisma.knowledgeSource.deleteMany({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!res.count) throw notFound("Knowledge source");
    return { ok: true };
  });

  /** "Try it before customers do": a test question, answered with the live settings. Nothing is sent to anyone. */
  r.post(
    "/ai/playground",
    {
      onRequest: [app.member()],
      config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
      schema: { tags: ["ai"], body: z.object({ question: z.string().min(1).max(1000), tone: z.enum(["FRIENDLY", "PLAIN", "FORMAL"]).optional(), history: z.array(z.object({ from: z.enum(["customer", "ai"]), text: z.string() })).max(20).default([]) }) },
    },
    async (req) => {
      const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: req.ctx.workspaceId } });
      if ((await creditsLeft(ws.id)).left <= 0) throw badRequest("AI credits are used up for this month");
      const [settings, catalog, zones, knowledge] = await Promise.all([loadSettings(ws.id), loadCatalog(ws.id), loadZones(ws.id), searchKnowledge(ws.id, req.body.question)]);
      const started = Date.now();
      const ctx = {
        business: { name: ws.name, place: ws.place },
        settings: { ...settings, tone: req.body.tone ?? settings.tone },
        channel: "Playground",
        contact: { name: "Test customer", ordersCount: 0 },
        recentOrders: [],
        catalog,
        zones,
        knowledge,
        transcript: [...req.body.history, { from: "customer" as const, text: req.body.question }].map((m) => ({ ...m, at: "now" })),
      };
      const { decision, usage } = await ai.reply(ctx);
      const latencyMs = Date.now() - started;
      await prisma.aiReplyLog.create({ data: { workspaceId: ws.id, kind: "playground", model: usage.model, promptVersion: "reply-v1", intent: decision.intent, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, latencyMs } });
      await addUsage(ws.id, { aiCredits: 1 });
      const unknown = findUnknownAmounts(decision.reply, ctx);
      return {
        reply: decision.reply,
        language: decision.language,
        intent: decision.intent,
        handoff: decision.handoff || unknown.length > 0,
        handoffReason: unknown.length ? `quoted ${unknown.join(", ")} taka, which is not in the catalog` : decision.handoffReason,
        sources: knowledge.map((k) => k.title),
        latencyMs,
      };
    },
  );

  r.get("/ai/usage", { onRequest: [app.member()], schema: { tags: ["ai"] } }, async (req) => {
    const ws = req.ctx.workspaceId;
    const since = new Date(`${currentPeriod()}-01T00:00:00Z`);
    const [credits, logs, byKind] = await Promise.all([
      creditsLeft(ws),
      prisma.aiReplyLog.aggregate({ where: { workspaceId: ws, createdAt: { gte: since } }, _sum: { inputTokens: true, outputTokens: true }, _avg: { latencyMs: true }, _count: true }),
      prisma.aiReplyLog.groupBy({ by: ["kind"], where: { workspaceId: ws, createdAt: { gte: since } }, _count: true }),
    ]);
    return {
      period: currentPeriod(),
      credits,
      calls: logs._count,
      inputTokens: logs._sum.inputTokens ?? 0,
      outputTokens: logs._sum.outputTokens ?? 0,
      avgLatencyMs: Math.round(logs._avg.latencyMs ?? 0),
      byKind: Object.fromEntries(byKind.map((k) => [k.kind, k._count])),
    };
  });

  // ---- automation: keyword rules that run before the AI ----
  const RuleBody = z.object({ name: z.string().min(1), keywords: z.array(z.string().min(1)).min(1), replyText: z.string().nullable().optional(), addTag: z.string().nullable().optional(), handoff: z.boolean().default(false), enabled: z.boolean().default(true), position: z.number().int().default(0) });
  r.get("/automation/rules", { onRequest: [app.member()], schema: { tags: ["automation"] } }, async (req) => prisma.automationRule.findMany({ where: { workspaceId: req.ctx.workspaceId }, orderBy: { position: "asc" } }));
  r.post("/automation/rules", { onRequest: [app.member("ADMIN")], schema: { tags: ["automation"], body: RuleBody } }, async (req, reply) => reply.code(201).send(await prisma.automationRule.create({ data: { ...req.body, workspaceId: req.ctx.workspaceId } })));
  r.patch("/automation/rules/:id", { onRequest: [app.member("ADMIN")], schema: { tags: ["automation"], params: IdParam, body: RuleBody.partial() } }, async (req) => {
    const res = await prisma.automationRule.updateMany({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId }, data: req.body });
    if (!res.count) throw notFound("Rule");
    return prisma.automationRule.findUniqueOrThrow({ where: { id: req.params.id } });
  });
  r.delete("/automation/rules/:id", { onRequest: [app.member("ADMIN")], schema: { tags: ["automation"], params: IdParam } }, async (req) => {
    const res = await prisma.automationRule.deleteMany({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!res.count) throw notFound("Rule");
    return { ok: true };
  });
}
