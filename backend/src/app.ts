import Fastify, { type FastifyError } from "fastify";
import cors from "@fastify/cors";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import multipart from "@fastify/multipart";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import { serializerCompiler, validatorCompiler, jsonSchemaTransform, hasZodFastifySchemaValidationErrors } from "fastify-type-provider-zod";
import { env } from "./config/env.ts";
import { AppError } from "./lib/errors.ts";
import { prisma } from "./lib/prisma.ts";
import authPlugin from "./plugins/auth.ts";
import authRoutes from "./routes/auth.ts";
import workspaceRoutes from "./routes/workspaces.ts";
import channelRoutes from "./routes/channels.ts";
import webhookRoutes from "./routes/webhooks.ts";
import conversationRoutes from "./routes/conversations.ts";
import contactRoutes from "./routes/contacts.ts";
import commentRoutes from "./routes/comments.ts";
import leadRoutes from "./routes/leads.ts";
import orderRoutes from "./routes/orders.ts";
import catalogRoutes from "./routes/catalog.ts";
import aiRoutes from "./routes/ai.ts";
import automationRoutes from "./routes/automation.ts";
import postRoutes from "./routes/posts.ts";
import dashboardRoutes from "./routes/dashboard.ts";
import widgetRoutes from "./routes/widget.ts";
import integrationRoutes from "./routes/integrations.ts";
import payRoutes from "./routes/pay.ts";
import posRoutes from "./routes/pos.ts";
import accountRoutes from "./routes/accounts.ts";
import teamRoutes from "./routes/team.ts";
import adsRoutes from "./routes/ads.ts";
import callRoutes, { voiceWebhookRoutes } from "./routes/calls.ts";
import userRoutes from "./routes/users.ts";
import stockRoutes from "./routes/stock.ts";
import shopRoutes from "./routes/shop.ts";
import dataRoutes from "./routes/data.ts";
import mediaRoutes, { localFiles } from "./routes/media.ts";
import siteRoutes, { refreshDomains, rewriteForDomain, storefrontApi, storefrontRoutes } from "./routes/sites.ts";

declare module "fastify" {
  interface FastifyRequest {
    rawBody?: Buffer;
  }
}

export async function buildApp() {
  const app = Fastify({
    logger: env.NODE_ENV === "development" ? { transport: { target: "pino-pretty", options: { translateTime: "HH:MM:ss", ignore: "pid,hostname" } } } : env.NODE_ENV !== "test",
    trustProxy: true,
    // Order imports can be a few MB of CSV.
    bodyLimit: 10 * 1024 * 1024,
    genReqId: () => crypto.randomUUID(),
    // Shops on their own domain: shop.example.com/about is served as /s/<slug>/about.
    rewriteUrl: (req) => rewriteForDomain(req.headers.host, req.url ?? "/"),
  });

  // Keep the raw body: webhook signatures are computed over the exact bytes.
  app.addContentTypeParser("application/json", { parseAs: "buffer" }, (req, body, done) => {
    (req as any).rawBody = body;
    if (!body.length) return done(null, undefined);
    try {
      done(null, JSON.parse(body.toString("utf8")));
    } catch (err: any) {
      err.statusCode = 400;
      done(err, undefined);
    }
  });

  // Payment gateways (SSLCommerz, aamarPay) and phone providers (Twilio) post HTML forms.
  app.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "buffer" }, (req, body, done) => {
    (req as any).rawBody = body;
    done(null, Object.fromEntries(new URLSearchParams(body.toString("utf8"))));
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(cors, { origin: env.CORS_ORIGINS.split(",").map((s) => s.trim()), credentials: true, methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"], allowedHeaders: ["Content-Type", "Authorization", "X-Workspace-Id", "Idempotency-Key"] });
  await app.register(cookie);
  await app.register(rateLimit, { max: env.RATE_LIMIT_MAX, timeWindow: "1 minute" });
  await app.register(multipart, { limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
  await app.register(swagger, {
    openapi: {
      info: { title: "Dakghor API", version: "0.1.0", description: "AI social inbox, orders and courier for online shops. Send `Authorization: Bearer <accessToken>` and `X-Workspace-Id` on workspace routes. Money is in the workspace currency's minor unit (paisa, cents): fields are still named *Paisa." },
      components: { securitySchemes: { bearer: { type: "http", scheme: "bearer" } } },
      security: [{ bearer: [] }],
    },
    transform: jsonSchemaTransform,
  });
  await app.register(swaggerUi, { routePrefix: "/docs" });
  await app.register(authPlugin);

  app.setErrorHandler((err: FastifyError, req, reply) => {
    if (hasZodFastifySchemaValidationErrors(err)) {
      return reply.code(400).send({ error: "validation_error", message: "Some fields are not valid", details: err.validation.map((v) => ({ path: v.instancePath, message: v.message })) });
    }
    if (err instanceof AppError) return reply.code(err.statusCode).send({ error: err.code, message: err.message, details: err.details });
    if ((err as any).code === "P2025") return reply.code(404).send({ error: "not_found", message: "Not found" });
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: err.code ?? "error", message: err.message });
    req.log.error(err);
    return reply.code(500).send({ error: "internal", message: "Something went wrong on our side", requestId: req.id });
  });

  app.get("/health", { schema: { hide: true } }, async () => {
    await prisma.$queryRaw`SELECT 1`;
    return { ok: true, time: new Date().toISOString() };
  });

  await app.register(
    async (api) => {
      for (const routes of [authRoutes, workspaceRoutes, channelRoutes, webhookRoutes, conversationRoutes, contactRoutes, commentRoutes, leadRoutes, orderRoutes, catalogRoutes, aiRoutes, automationRoutes, postRoutes, dashboardRoutes, widgetRoutes, integrationRoutes, payRoutes, posRoutes, accountRoutes, teamRoutes, adsRoutes, callRoutes, voiceWebhookRoutes, siteRoutes, storefrontApi, userRoutes, stockRoutes, shopRoutes, dataRoutes, mediaRoutes]) {
        await api.register(routes);
      }
    },
    { prefix: "/api/v1" },
  );
  // widget.js is served at the root too, so the embed URL stays short.
  app.get("/widget.js", (_req, reply) => reply.redirect("/api/v1/widget.js"));
  // Published websites from the website builder.
  // Uploaded pictures and videos, when they are kept on this computer.
  await app.register(localFiles);
  await app.register(storefrontRoutes);
  await refreshDomains().catch(() => {});
  setInterval(() => refreshDomains().catch(() => {}), 60_000).unref();

  return app;
}
