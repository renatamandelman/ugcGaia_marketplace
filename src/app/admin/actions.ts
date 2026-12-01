"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin";
import { dispatchPendingEmails, queueEmailDispatch } from "@/lib/email/dispatch";

/**
 * Acciones del superadmin. Cada una vuelve a verificar que quien la llama
 * sea admin: una server action se puede invocar aunque el botón no esté
 * en pantalla.
 */

function back(path: string, result: { ok?: string; error?: string }): never {
  const params = new URLSearchParams();
  if (result.ok) params.set("ok", result.ok);
  if (result.error) params.set("error", result.error);
  redirect(`${path}?${params.toString()}`);
}

function field(formData: FormData, name: string): string {
  return String(formData.get(name) ?? "").trim();
}

// ---------- Usuarios ----------

export async function setUserSuspension(formData: FormData): Promise<void> {
  const { user, admin } = await requireAdmin();
  const userId = field(formData, "userId");
  const suspend = field(formData, "suspend") === "1";
  const reason = field(formData, "reason");
  const returnTo = field(formData, "returnTo") || "/admin/users";

  if (!userId) back(returnTo, { error: "Falta el usuario." });
  if (userId === user.id) back(returnTo, { error: "No podés suspender tu propia cuenta." });
  if (suspend && reason.length < 5) {
    back(returnTo, { error: "Escribí el motivo de la suspensión (mínimo 5 caracteres)." });
  }

  const { error } = await admin
    .from("profiles")
    .update({
      suspended_at: suspend ? new Date().toISOString() : null,
      suspension_reason: suspend ? reason : null,
    })
    .eq("id", userId);

  if (error) back(returnTo, { error: error.message });

  await admin.rpc("notify", {
    p_user_id: userId,
    p_type: suspend ? "account_suspended" : "account_restored",
    p_title: suspend ? "Suspendimos tu cuenta" : "Reactivamos tu cuenta",
    p_body: suspend
      ? `Motivo: ${reason}. Mientras dure la suspensión no podés publicar, postularte ni enviar mensajes.`
      : "Ya podés volver a usar Gaia con normalidad.",
    p_link: "/profile",
  });

  queueEmailDispatch();
  revalidatePath("/admin", "layout");
  back(returnTo, { ok: suspend ? "Cuenta suspendida." : "Cuenta reactivada." });
}

// ---------- Campañas ----------

export async function moderateCampaign(formData: FormData): Promise<void> {
  const { admin } = await requireAdmin();
  const campaignId = field(formData, "campaignId");
  const action = field(formData, "action");
  const note = field(formData, "note");
  const returnTo = field(formData, "returnTo") || "/admin/campaigns";

  const { data: campaign } = await admin
    .from("campaigns")
    .select("id, title, brand_id")
    .eq("id", campaignId)
    .maybeSingle();

  if (!campaign) back(returnTo, { error: "La campaña no existe." });

  let patch: Record<string, unknown>;
  let notice: { title: string; body: string } | null = null;

  switch (action) {
    case "hide":
      if (note.length < 5) back(returnTo, { error: "Explicá por qué ocultás la campaña." });
      patch = { hidden_at: new Date().toISOString(), moderation_note: note };
      notice = {
        title: `Ocultamos tu campaña "${campaign!.title}"`,
        body: `No aparece en el feed ni en la búsqueda. Motivo: ${note}`,
      };
      break;
    case "unhide":
      patch = { hidden_at: null, moderation_note: null };
      notice = {
        title: `Tu campaña "${campaign!.title}" volvió a estar visible`,
        body: "Ya aparece de nuevo en el feed.",
      };
      break;
    case "close":
      patch = { status: "closed" };
      notice = {
        title: `Cerramos tu campaña "${campaign!.title}"`,
        body: note ? `Ya no recibe postulaciones. Motivo: ${note}` : "Ya no recibe postulaciones.",
      };
      break;
    default:
      back(returnTo, { error: "Acción inválida." });
  }

  const { error } = await admin.from("campaigns").update(patch).eq("id", campaignId);
  if (error) back(returnTo, { error: error.message });

  if (notice) {
    await admin.rpc("notify", {
      p_user_id: campaign!.brand_id,
      p_type: "campaign_moderated",
      p_title: notice.title,
      p_body: notice.body,
      p_link: `/campaigns/${campaignId}`,
    });
  }

  queueEmailDispatch();
  revalidatePath("/campaigns");
  revalidatePath("/");
  revalidatePath("/admin", "layout");
  back(returnTo, { ok: "Campaña actualizada." });
}

// ---------- Disputas ----------

export async function resolveDispute(formData: FormData): Promise<void> {
  const { user, admin } = await requireAdmin();
  const disputeId = field(formData, "disputeId");
  const resolution = field(formData, "resolution");
  const note = field(formData, "note");

  if (resolution !== "release" && resolution !== "refund") {
    back("/admin/disputes", { error: "Elegí liberar o devolver el pago." });
  }

  const { error } = await admin.rpc("admin_resolve_dispute", {
    p_dispute_id: disputeId,
    p_resolution: resolution,
    p_note: note,
    p_admin_id: user.id,
  });

  if (error) back("/admin/disputes", { error: error.message });

  queueEmailDispatch();
  revalidatePath("/admin", "layout");
  revalidatePath("/collaborations", "layout");
  back("/admin/disputes", {
    ok:
      resolution === "release"
        ? "Disputa resuelta: se liberó el pago al creador."
        : "Disputa resuelta: el pago volvió a la cuenta de la campaña.",
  });
}

// ---------- Retiros ----------

/**
 * Marca un retiro como pagado. Es el paso manual que haría un payout real:
 * el admin transfiere al CBU/alias y lo registra acá (dispara el mail de cobro).
 */
export async function markWithdrawalPaid(formData: FormData): Promise<void> {
  const { admin } = await requireAdmin();
  const withdrawalId = field(formData, "withdrawalId");

  const { data, error } = await admin
    .from("withdrawals")
    .update({ status: "paid", settled_at: new Date().toISOString() })
    .eq("id", withdrawalId)
    .eq("status", "pending")
    .select("id");

  if (error) back("/admin/withdrawals", { error: error.message });
  if (!data || data.length === 0) {
    back("/admin/withdrawals", { error: "El retiro ya no está pendiente." });
  }

  queueEmailDispatch();
  revalidatePath("/admin", "layout");
  back("/admin/withdrawals", { ok: "Retiro marcado como pagado. Le avisamos al creador." });
}

// ---------- Mails ----------

export async function retryEmail(formData: FormData): Promise<void> {
  const { admin } = await requireAdmin();
  const notificationId = field(formData, "notificationId");

  const { error } = await admin
    .from("notifications")
    .update({ email_status: "pending", email_attempts: 0, email_error: null })
    .eq("id", notificationId)
    .in("email_status", ["failed", "skipped"]);

  if (error) back("/admin/emails", { error: error.message });

  const result = await dispatchPendingEmails(10);
  back("/admin/emails", {
    ok: `Reintento: ${result.sent} enviados, ${result.failed} con error.`,
  });
}

export async function sendPendingEmailsNow(): Promise<void> {
  await requireAdmin();
  const result = await dispatchPendingEmails(50);
  back("/admin/emails", {
    ok: `${result.sent} enviados · ${result.skipped} omitidos · ${result.failed} con error.`,
  });
}

// ---------- Soporte ----------

export async function adminReplySupport(formData: FormData): Promise<void> {
  const { user, admin } = await requireAdmin();
  const ticketId = field(formData, "ticketId");
  const body = field(formData, "body");
  const close = field(formData, "close") === "1";
  const path = `/admin/support/${ticketId}`;

  const { error } = await admin.rpc("admin_reply_support", {
    p_ticket_id: ticketId,
    p_body: body,
    p_admin_id: user.id,
    p_close: close,
  });

  if (error) back(path, { error: error.message });

  queueEmailDispatch();
  revalidatePath("/admin", "layout");
  back(path, { ok: close ? "Respondiste y cerraste el pedido." : "Respuesta enviada." });
}

export async function setSupportStatus(formData: FormData): Promise<void> {
  const { user, admin } = await requireAdmin();
  const ticketId = field(formData, "ticketId");
  const status = field(formData, "status");
  const path = `/admin/support/${ticketId}`;

  const { error } = await admin.rpc("admin_set_support_status", {
    p_ticket_id: ticketId,
    p_status: status,
    p_admin_id: user.id,
  });

  if (error) back(path, { error: error.message });

  revalidatePath("/admin", "layout");
  back(path, { ok: status === "closed" ? "Pedido cerrado." : "Pedido reabierto." });
}
