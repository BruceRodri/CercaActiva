import Fastify from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { env } from "./config/env.js";
import { requestRoutes } from "./modules/requests/routes.js";

export async function buildApp() {
  const app = Fastify({ logger: true, bodyLimit: 16 * 1024 });
  await app.register(helmet);
  await app.register(cors, { origin: [env.FRONTEND_ORIGIN], methods: ["GET", "POST", "PATCH", "OPTIONS"] });
  await app.register(rateLimit, { max: 120, timeWindow: "1 minute" });

  app.get("/health", async () => ({ status: "ok", service: "cercaactiva-api" }));
  await app.register(requestRoutes, { prefix: "/api/v1/requests" });

  app.setErrorHandler((error, _request, reply) => {
    const statusCode = error instanceof Error && "statusCode" in error && typeof error.statusCode === "number" ? error.statusCode : 500;
    const message = error instanceof Error ? error.message : "Error interno del servicio.";
    if (statusCode >= 500) app.log.error(error);
    else app.log.warn({ statusCode, message }, "Request rejected");
    return reply.code(statusCode).send({ error: statusCode >= 500 ? "Error interno del servicio." : message });
  });

  return app;
}
