import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { supabaseForRequest } from "../../plugins/supabase.js";
import { createRequestSchema, updateRequestSchema } from "./schema.js";

const requestFields = "id, code, citizen_id, citizen_name, brigade_key, brigade_name, subtopic, description, latitude, longitude, reference, status, provider_name, scheduled_for, attention_place, created_at, updated_at";
const idParams = z.object({ id: z.string().uuid() });
const codeParams = z.object({ code: z.string().trim().toUpperCase().regex(/^CA-[A-F0-9]{8}$/) });

async function requireUser(request: FastifyRequest) {
  const context = supabaseForRequest(request);
  if (!context) throw Object.assign(new Error("Autenticación requerida."), { statusCode: 401 });
  const { client, token } = context;
  const { data: { user }, error } = await client.auth.getUser(token);
  if (error || !user) throw Object.assign(new Error("Sesión inválida o vencida."), { statusCode: 401 });
  return { client, user };
}

export async function requestRoutes(app: FastifyInstance) {
  app.get("/", async (request, reply) => {
    const { client } = await requireUser(request);
    const { data, error } = await client.from("requests").select(requestFields).order("created_at", { ascending: false }).limit(500);
    if (error) return reply.code(400).send({ error: "No se pudieron consultar las solicitudes." });
    return { data };
  });

  app.get("/history", async (request, reply) => {
    const { client } = await requireUser(request);
    const { data: rows, error } = await client.from("requests").select(requestFields).order("created_at", { ascending: false }).limit(500);
    if (error) return reply.code(400).send({ error: "No se pudo consultar el historial." });
    const ids = (rows ?? []).map((row) => row.id);
    if (!ids.length) return { data: [] };
    const { data: events, error: eventsError } = await client.from("request_events").select("id, request_id, event_type, old_status, new_status, message, created_at").in("request_id", ids).order("created_at").limit(2500);
    if (eventsError) return reply.code(400).send({ error: "No se pudo consultar la línea de tiempo." });
    return { data: rows.map((row) => ({ ...row, events: (events ?? []).filter((event) => event.request_id === row.id) })) };
  });

  app.post("/", async (request, reply) => {
    const { client, user } = await requireUser(request);
    const parsed = createRequestSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Datos incompletos o inválidos.", details: parsed.error.flatten() });
    const { data, error } = await client.from("requests").insert({ ...parsed.data, citizen_id: user.id }).select(requestFields).single();
    if (error) return reply.code(400).send({ error: "No se pudo registrar la solicitud." });
    return reply.code(201).send({ data });
  });

  app.get("/code/:code", async (request, reply) => {
    const { client } = await requireUser(request);
    const parsed = codeParams.safeParse(request.params);
    if (!parsed.success) return reply.code(400).send({ error: "Código de solicitud inválido." });
    const { data, error } = await client.from("requests").select(requestFields).eq("code", parsed.data.code).maybeSingle();
    if (error) return reply.code(400).send({ error: "No se pudo consultar el código." });
    return { data };
  });

  app.get("/:id/events", async (request, reply) => {
    const { client } = await requireUser(request);
    const parsed = idParams.safeParse(request.params);
    if (!parsed.success) return reply.code(400).send({ error: "Solicitud inválida." });
    const { data, error } = await client.from("request_events").select("id, event_type, old_status, new_status, message, created_at").eq("request_id", parsed.data.id).order("created_at").limit(200);
    if (error) return reply.code(400).send({ error: "No se pudo consultar el historial." });
    return { data };
  });

  app.patch("/:id", async (request, reply) => {
    const { client } = await requireUser(request);
    const params = idParams.safeParse(request.params);
    const parsed = updateRequestSchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.code(400).send({ error: "Actualización inválida.", details: parsed.success ? undefined : parsed.error.flatten() });
    const { data, error } = await client.from("requests").update(parsed.data).eq("id", params.data.id).select(requestFields).single();
    if (error) return reply.code(403).send({ error: "Solo un administrador autorizado puede responder este caso." });
    return { data };
  });
}
