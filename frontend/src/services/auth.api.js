import { supabase, supabaseConfigured } from "../lib/supabase.js";

function requireBackend() {
  if (!supabaseConfigured) throw new Error("Falta configurar Supabase en frontend/.env.local.");
}

export async function registerCitizen({ email, password, displayName }) {
  requireBackend();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { display_name: displayName } },
  });
  if (error) throw error;
  return data;
}

export async function signIn({ email, password }) {
  requireBackend();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function signOut() {
  requireBackend();
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function getCurrentProfile() {
  requireBackend();
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (!session) return null;
  const { data: { user }, error: authError } = await supabase.auth.getUser(session.access_token);
  if (authError) throw authError;
  if (!user) return null;
  const { data, error } = await supabase.from("profiles").select("id, display_name, role").eq("id", user.id).single();
  if (error) throw error;
  return { ...data, email: user.email };
}
