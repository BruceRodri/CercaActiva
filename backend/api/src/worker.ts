import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { createRequestSchema, updateRequestSchema } from "./modules/requests/schema.js";

interface Env {
  SUPABASE_URL: string;
  SUPABASE_PUBLISHABLE_KEY: string;
  ASSETS: { fetch(request: Request): Promise<Response> };
}

const fields = "id, code, citizen_id, citizen_name, brigade_key, brigade_name, subtopic, description, latitude, longitude, reference, status, provider_name, scheduled_for, attention_place, created_at, updated_at";
const uuid = z.string().uuid();
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === "/health") return json({ status: "ok", service: "cercaactiva-api" });
    if (!path.startsWith("/api/")) return env.ASSETS.fetch(request);
    const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
    if (!token) return json({ error: "Autenticación requerida." }, 401);
    try {
      const client = createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });
      const { data: { user }, error: authError } = await client.auth.getUser(token);
      if (authError || !user) return json({ error: "Sesión inválida o vencida." }, 401);
      const base = "/api/v1/requests";
      if (request.method === "GET" && (path === base || path === `${base}/` || path === `${base}/history`)) {
        const { data: rows, error } = await client.from("requests").select(fields).order("created_at", { ascending: false }).limit(500);
        if (error) return json({ error: "No se pudieron consultar las solicitudes." }, 400);
        if (path !== `${base}/history` || !rows?.length) return json({ data: rows ?? [] });
        const { data: events, error: eventsError } = await client.from("request_events").select("id, request_id, event_type, old_status, new_status, message, created_at").in("request_id", rows.map(row => row.id)).order("created_at").limit(2500);
        if (eventsError) return json({ error: "No se pudo consultar la línea de tiempo." }, 400);
        return json({ data: rows.map(row => ({ ...row, events: (events ?? []).filter(event => event.request_id === row.id) })) });
      }
      if (request.method === "POST" && (path === base || path === `${base}/`)) {
        const body = await request.text();
        if (body.length > 16384) return json({ error: "Solicitud demasiado grande." }, 413);
        const parsed = createRequestSchema.safeParse(JSON.parse(body));
        if (!parsed.success) return json({ error: "Datos incompletos o inválidos.", details: parsed.error.flatten() }, 400);
        const { data, error } = await client.from("requests").insert({ ...parsed.data, citizen_id: user.id }).select(fields).single();
        return error ? json({ error: "No se pudo registrar la solicitud." }, 400) : json({ data }, 201);
      }
      const codeMatch = path.match(/^\/api\/v1\/requests\/code\/(.+)$/);
      if (request.method === "GET" && codeMatch) {
        const code = decodeURIComponent(codeMatch[1]).trim().toUpperCase();
        if (!/^CA-[A-F0-9]{8}$/.test(code)) return json({ error: "Código de solicitud inválido." }, 400);
        const { data, error } = await client.from("requests").select(fields).eq("code", code).maybeSingle();
        return error ? json({ error: "No se pudo consultar el código." }, 400) : json({ data });
      }
      const match = path.match(/^\/api\/v1\/requests\/([^/]+)(\/events)?$/);
      if (match && !uuid.safeParse(match[1]).success) return json({ error: "Solicitud inválida." }, 400);
      if (match && request.method === "GET" && match[2]) {
        const { data, error } = await client.from("request_events").select("id, event_type, old_status, new_status, message, created_at").eq("request_id", match[1]).order("created_at").limit(200);
        return error ? json({ error: "No se pudo consultar el historial." }, 400) : json({ data });
      }
      if (match && !match[2] && request.method === "PATCH") {
        const body = await request.text();
        if (body.length > 16384) return json({ error: "Solicitud demasiado grande." }, 413);
        const parsed = updateRequestSchema.safeParse(JSON.parse(body));
        if (!parsed.success) return json({ error: "Actualización inválida.", details: parsed.error.flatten() }, 400);
        const { data, error } = await client.from("requests").update(parsed.data).eq("id", match[1]).select(fields).single();
        return error ? json({ error: "Solo un administrador autorizado puede responder este caso." }, 403) : json({ data });
      }
      return json({ error: "Ruta no encontrada." }, 404);
    } catch (error) {
      if (error instanceof SyntaxError) return json({ error: "JSON inválido." }, 400);
      console.error(error);
      return json({ error: "Error interno del servicio." }, 500);
    }
  },
};
