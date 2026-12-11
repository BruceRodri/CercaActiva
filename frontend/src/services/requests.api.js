import { supabase, supabaseConfigured } from "../lib/supabase.js";
import { apiRequest } from "./http.js";

const toUiRequest = (row) => ({
  id: row.id,
  code: row.code,
  lat: row.latitude,
  lng: row.longitude,
  reference: row.reference,
  category: row.brigade_name,
  service: [row.brigade_name, row.subtopic],
  description: row.description,
  name: row.citizen_name,
  status: row.status,
  createdAt: row.created_at,
  provider: row.provider_name || "",
  date: row.scheduled_for || "",
  dateLabel: row.scheduled_for ? new Date(row.scheduled_for).toLocaleString("es-EC", { dateStyle: "medium", timeStyle: "short" }) : "",
  place: row.attention_place || "",
  events: row.events || [],
  adminRespondedAt: row.events?.find((event) => ["accepted", "unavailable"].includes(event.event_type))?.created_at,
  confirmedAt: row.events?.find((event) => event.event_type === "scheduled")?.created_at,
});

function requireBackend() {
  if (!supabaseConfigured) throw new Error("Falta configurar el backend de staging.");
}

export async function listRequests() {
  requireBackend();
  const rows = await apiRequest("/api/v1/requests");
  return rows.map(toUiRequest);
}

export async function listHistory() {
  requireBackend();
  const rows = await apiRequest("/api/v1/requests/history");
  return rows.map(toUiRequest);
}

export async function createRequest(input) {
  requireBackend();
  const row = await apiRequest("/api/v1/requests", { method: "POST", body: JSON.stringify(input) });
  return toUiRequest(row);
}

export async function findMyRequestByCode(code) {
  requireBackend();
  const row = await apiRequest(`/api/v1/requests/code/${encodeURIComponent(code.trim().toUpperCase())}`);
  return row ? toUiRequest(row) : null;
}

export async function listRequestEvents(requestId) {
  requireBackend();
  return apiRequest(`/api/v1/requests/${requestId}/events`);
}

export async function respondToRequest(requestId, { status, providerName, scheduledFor, attentionPlace }) {
  requireBackend();
  const row = await apiRequest(`/api/v1/requests/${requestId}`, { method: "PATCH", body: JSON.stringify({ status, provider_name: providerName, scheduled_for: scheduledFor, attention_place: attentionPlace }) });
  return toUiRequest(row);
}
