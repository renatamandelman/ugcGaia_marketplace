import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Exige que el usuario logueado sea admin (tabla public.admins).
 *
 * Para quien no lo es, /admin directamente no existe (404): no se revela
 * que hay un panel. Devuelve el cliente con service role para leer y
 * moderar todo, así que SOLO se usa después de este chequeo.
 */
export async function requireAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) notFound();

  const { data: isAdmin } = await supabase.rpc("is_admin", { p_user_id: user.id });
  if (isAdmin !== true) notFound();

  return { user, admin: createAdminClient() };
}

/** Lee ?ok= / ?error= que dejan las acciones del panel al redirigir. */
export function flashFrom(
  params: Record<string, string | string[] | undefined>
): { ok?: string; error?: string } {
  return {
    ok: typeof params.ok === "string" ? params.ok : undefined,
    error: typeof params.error === "string" ? params.error : undefined,
  };
}
