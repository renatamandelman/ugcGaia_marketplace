"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { queueEmailDispatch } from "@/lib/email/dispatch";

export interface SupportFormState {
  error?: string;
  ok?: string;
}

function uuidOrNull(raw: FormDataEntryValue | null): string | null {
  const value = String(raw ?? "").trim();
  return /^[0-9a-f-]{36}$/i.test(value) ? value : null;
}

/** Abre un pedido de soporte y lleva al hilo. */
export async function openSupportTicket(
  _prev: SupportFormState,
  formData: FormData
): Promise<SupportFormState> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: ticketId, error } = await supabase.rpc("open_support_ticket", {
    p_subject: String(formData.get("subject") ?? ""),
    p_category: String(formData.get("category") ?? "general"),
    p_body: String(formData.get("body") ?? ""),
    p_collaboration_id: uuidOrNull(formData.get("collaborationId")),
    p_campaign_id: uuidOrNull(formData.get("campaignId")),
  });

  if (error) return { error: error.message };

  queueEmailDispatch();
  revalidatePath("/support");
  redirect(`/support/${ticketId}`);
}

/** El usuario responde en su pedido (si estaba cerrado, se reabre). */
export async function replySupportTicket(
  _prev: SupportFormState,
  formData: FormData
): Promise<SupportFormState> {
  const ticketId = String(formData.get("ticketId") ?? "");
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { error } = await supabase.rpc("reply_support_ticket", {
    p_ticket_id: ticketId,
    p_body: String(formData.get("body") ?? ""),
  });

  if (error) return { error: error.message };

  queueEmailDispatch();
  revalidatePath(`/support/${ticketId}`);
  revalidatePath("/support");
  return { ok: "Mensaje enviado." };
}
