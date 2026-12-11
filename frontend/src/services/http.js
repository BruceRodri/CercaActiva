import { supabase, supabaseConfigured } from "../lib/supabase.js";

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL;

export async function apiRequest(path, options = {}) {
  if (!apiBaseUrl) throw new Error("Falta configurar VITE_API_BASE_URL.");
  if (!supabaseConfigured) throw new Error("Falta configurar Supabase para iniciar sesión.");
  const { data: { session } } = await supabase.auth.getSession();
  const headers = new Headers(options.headers ?? {});
  headers.set("Content-Type", "application/json");
  if (session?.access_token) headers.set("Authorization", `Bearer ${session.access_token}`);
  const response = await fetch(`${apiBaseUrl.replace(/\/$/, "")}${path}`, { ...options, headers });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "No se pudo completar la operación.");
  return payload.data;
}
