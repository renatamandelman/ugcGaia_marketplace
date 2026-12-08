"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/safe-next";
import { siteUrl } from "@/lib/site-url";

export type UserRole = "creator" | "brand";

export interface AuthState {
  error?: string;
  success?: string;
}

export async function signUp(prev: AuthState, formData: FormData) {
  const supabase = await createClient();

  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  const fullName = String(formData.get("fullName") ?? "");
  // El registro público solo crea creadores o marcas (nunca admins).
  const rawRole = String(formData.get("role") ?? "creator");
  const role: UserRole = rawRole === "brand" ? "brand" : "creator";

  if (!email || !password || !fullName) {
    return { error: "Completá todos los campos." };
  }

  // Campos específicos de marca (industria requerida, sitio web opcional)
  const industry = role === "brand" ? String(formData.get("industry") ?? "") : "";
  const website = role === "brand" ? String(formData.get("website") ?? "") : "";

  if (role === "brand" && !industry) {
    return { error: "Indicá la industria de tu marca." };
  }

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: {
        role,
        full_name: fullName,
        ...(industry ? { industry } : {}),
        ...(website ? { website } : {}),
      },
      emailRedirectTo: `${siteUrl()}/auth/callback`,
    },
  });

  if (error) {
    return { error: error.message };
  }

  // Si el email no requiere confirmación, ya tenés sesión
  if (data.session) {
    redirect(role === "brand" ? "/profile" : "/dashboard");
  }

  return {
    success:
      "Revisá tu casilla de email para confirmar la cuenta. Cuando confirmes, podés ingresar.",
  };
}

export async function signIn(prev: AuthState, formData: FormData) {
  const supabase = await createClient();

  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");

  if (!email || !password) {
    return { error: "Completá email y contraseña." };
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) {
    return { error: "Email o contraseña incorrectos." };
  }

  // El rol real está en profiles (la metadata no existe en cuentas creadas
  // desde el dashboard de Supabase, como la del admin).
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", data.user.id)
    .maybeSingle();
  const role = profile?.role ?? data.user?.user_metadata?.role ?? "creator";
  const next = safeNext(formData.get("next"));
  if (next) redirect(next);
  redirect(role === "admin" ? "/admin" : role === "brand" ? "/profile" : "/dashboard");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}
