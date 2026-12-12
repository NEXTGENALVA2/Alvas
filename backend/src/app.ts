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
import dashboardRoutes from "./routes/dashboard.ts";
import widgetRoutes from "./routes/widget.ts";

declare module "fastify" {
  interface FastifyRequest {
    rawBody?: Buffer;
  }
}

export async function buildApp() {
  const app = Fastify({
    logger: env.NODE_ENV === "development" ? { transport: { target: "pino-pretty", options: { translateTime: "HH:MM:ss", ignore: "pid,hostname" } } } : env.NODE_ENV !== "test",
    trustProxy: true,
    bodyLimit: 5 * 1024 * 1024,
    genReqId: () => crypto.randomUUID(),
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

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(cors, { origin: env.CORS_ORIGINS.split(",").map((s) => s.trim()), credentials: true, methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"], allowedHeaders: ["Content-Type", "Authorization", "X-Workspace-Id", "Idempotency-Key"] });
  await app.register(cookie);
  await app.register(rateLimit, { max: 300, timeWindow: "1 minute" });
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
      for (const routes of [authRoutes, workspaceRoutes, channelRoutes, webhookRoutes, conversationRoutes, contactRoutes, commentRoutes, leadRoutes, orderRoutes, catalogRoutes, aiRoutes, dashboardRoutes, widgetRoutes]) {
        await api.register(routes);
      }
    },
    { prefix: "/api/v1" },
  );
  // widget.js is served at the root too, so the embed URL stays short.
  app.get("/widget.js", (_req, reply) => reply.redirect("/api/v1/widget.js"));

  return app;
}
