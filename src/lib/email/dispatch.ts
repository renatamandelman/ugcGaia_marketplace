import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/site-url";
import { renderNotificationEmail } from "@/lib/email/template";
import type { NotificationRow, NotificationType } from "@/lib/db-types";

/**
 * Envío de mails a partir de la cola de notificaciones.
 *
 * Cada notificación que crean los triggers de la base nace con
 * email_status = 'pending'. Este módulo las toma con claim_pending_emails()
 * (FOR UPDATE SKIP LOCKED, así dos procesos no mandan el mismo mail),
 * las manda por la API de Resend y deja el resultado en la fila.
 *
 * Se dispara:
 *  - después de cada acción que genera avisos (queueEmailDispatch → after())
 *  - desde /api/cron/emails, para reintentar lo que haya fallado
 */

/** Tipos que se avisan solo dentro de la app (el chat mandaría un mail por mensaje). */
const IN_APP_ONLY: ReadonlySet<NotificationType> = new Set(["message_received"]);

const MAX_ATTEMPTS = 3;

export function isEmailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY);
}

function fromAddress(): string {
  return process.env.EMAIL_FROM || "GaiaUGC <onboarding@resend.dev>";
}

async function sendWithResend(input: {
  to: string;
  subject: string;
  html: string;
  text: string;
  idempotencyKey: string;
}): Promise<void> {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
      // Si un reintento llega a Resend dos veces, manda un solo mail.
      "Idempotency-Key": input.idempotencyKey,
    },
    body: JSON.stringify({
      from: fromAddress(),
      to: [input.to],
      subject: input.subject,
      html: input.html,
      text: input.text,
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Resend ${response.status}: ${detail.slice(0, 300)}`);
  }
}

export interface DispatchResult {
  sent: number;
  skipped: number;
  failed: number;
}

export async function dispatchPendingEmails(limit = 20): Promise<DispatchResult> {
  const result: DispatchResult = { sent: 0, skipped: 0, failed: 0 };

  // Sin API key no tomamos nada: quedan en cola hasta que se configure
  // (y lo que pase de 48 h se descarta solo, para no mandar avisos viejos).
  if (!isEmailConfigured()) return result;

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("claim_pending_emails", {
    p_limit: limit,
  });

  if (error) {
    console.error("[emails] No se pudo tomar la cola:", error.message);
    return result;
  }

  const rows = (data ?? []) as NotificationRow[];
  if (rows.length === 0) return result;

  const userIds = [...new Set(rows.map((row) => row.user_id))];
  const { data: profiles } = await admin
    .from("profiles")
    .select("id, full_name, email_notifications")
    .in("id", userIds);

  const profileById = new Map(
    (profiles ?? []).map((profile) => [profile.id as string, profile])
  );
  const emailById = new Map<string, string | null>();
  const baseUrl = siteUrl();

  for (const row of rows) {
    const profile = profileById.get(row.user_id);
    const finish = (patch: Record<string, unknown>) =>
      admin.from("notifications").update(patch).eq("id", row.id);

    if (IN_APP_ONLY.has(row.type) || profile?.email_notifications === false) {
      await finish({
        email_status: "skipped",
        email_error: IN_APP_ONLY.has(row.type)
          ? "Solo in-app"
          : "El usuario desactivó los mails",
      });
      result.skipped++;
      continue;
    }

    if (!emailById.has(row.user_id)) {
      const { data: userData } = await admin.auth.admin.getUserById(row.user_id);
      emailById.set(row.user_id, userData.user?.email ?? null);
    }
    const to = emailById.get(row.user_id);

    if (!to) {
      await finish({ email_status: "skipped", email_error: "Sin mail" });
      result.skipped++;
      continue;
    }

    const content = renderNotificationEmail({
      type: row.type,
      title: row.title,
      body: row.body,
      link: row.link,
      recipientName: (profile?.full_name as string | null) ?? null,
      baseUrl,
    });

    try {
      await sendWithResend({ to, ...content, idempotencyKey: row.id });
      await finish({
        email_status: "sent",
        emailed_at: new Date().toISOString(),
        email_error: null,
      });
      result.sent++;
    } catch (sendError) {
      const message =
        sendError instanceof Error ? sendError.message : "Error desconocido";
      const attempts = row.email_attempts ?? 1;
      await finish({
        email_status: attempts >= MAX_ATTEMPTS ? "failed" : "pending",
        email_error: message,
      });
      result.failed++;
    }
  }

  return result;
}

/**
 * Agenda el envío para después de responder: la acción del usuario no
 * espera a Resend. Usar en cualquier server action o route handler que
 * genere notificaciones.
 */
export function queueEmailDispatch(): void {
  if (!isEmailConfigured()) return;
  after(async () => {
    try {
      await dispatchPendingEmails();
    } catch (error) {
      console.error("[emails] Falló el envío en segundo plano:", error);
    }
  });
}
