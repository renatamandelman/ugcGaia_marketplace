import type { NotificationType } from "@/lib/db-types";

/** Etapa de la colaboración a la que pertenece cada aviso (se muestra en el mail). */
const stageLabel: Partial<Record<NotificationType, string>> = {
  new_brief_match: "Brief",
  brief_available: "Brief",
  application_received: "Postulación",
  application_accepted: "Postulación",
  application_rejected: "Postulación",
  deliverable_submitted: "Entrega",
  changes_requested: "Entrega",
  deliverable_approved: "Aprobación",
  collaboration_cancelled: "Colaboración",
  payment_released: "Cobro",
  campaign_funded: "Pagos",
  card_refund: "Pagos",
  withdrawal_requested: "Cobro",
  withdrawal_paid: "Cobro",
  premium_activated: "Premium",
  premium_renewed: "Premium",
  premium_payment_failed: "Premium",
  premium_cancelled: "Premium",
  dispute_opened: "Disputa",
  dispute_resolved: "Disputa",
  account_suspended: "Tu cuenta",
  account_restored: "Tu cuenta",
  campaign_moderated: "Moderación",
  support_ticket: "Soporte",
  support_reply: "Soporte",
};

const ctaLabel: Partial<Record<NotificationType, string>> = {
  new_brief_match: "Ver el brief",
  brief_available: "Ver la colaboración",
  application_received: "Revisar la postulación",
  deliverable_submitted: "Revisar la entrega",
  changes_requested: "Ver el feedback",
  campaign_funded: "Ver el estado de cuenta",
  card_refund: "Ver el estado de cuenta",
  withdrawal_requested: "Ver mi wallet",
  withdrawal_paid: "Ver mi wallet",
  premium_payment_failed: "Revisar mi plan",
  dispute_opened: "Ver la disputa",
  support_ticket: "Responder el pedido",
  support_reply: "Ver la respuesta",
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface EmailContent {
  subject: string;
  html: string;
  text: string;
}

/** Arma el mail de una notificación. HTML con estilos inline (los clientes de mail ignoran <style>). */
export function renderNotificationEmail(input: {
  type: NotificationType;
  title: string;
  body: string | null;
  link: string | null;
  recipientName: string | null;
  baseUrl: string;
}): EmailContent {
  const stage = stageLabel[input.type] ?? "GaiaUGC";
  const url = input.link
    ? `${input.baseUrl}${input.link.startsWith("/") ? "" : "/"}${input.link}`
    : input.baseUrl;
  const cta = ctaLabel[input.type] ?? "Abrir en Gaia";
  const greeting = input.recipientName?.trim()
    ? `Hola, ${input.recipientName.trim().split(" ")[0]}:`
    : "Hola:";
  const settingsUrl = `${input.baseUrl}/profile`;

  const html = `<!doctype html>
<html lang="es">
  <body style="margin:0;padding:0;background:#f7f4ee;font-family:Arial,Helvetica,sans-serif;color:#1a1a1a;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f4ee;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e8d5a3;border-radius:16px;">
            <tr>
              <td style="padding:24px 28px;border-bottom:1px solid #efe9e1;">
                <span style="font-size:18px;font-weight:bold;color:#022720;">GaiaUGC</span>
                <span style="float:right;font-size:11px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:#006b5f;background:#C2F2E4;border-radius:999px;padding:4px 10px;">${escapeHtml(stage)}</span>
              </td>
            </tr>
            <tr>
              <td style="padding:28px;">
                <p style="margin:0 0 12px;font-size:14px;color:#6b6154;">${escapeHtml(greeting)}</p>
                <h1 style="margin:0 0 12px;font-size:20px;line-height:28px;color:#1a1a1a;">${escapeHtml(input.title)}</h1>
                ${
                  input.body
                    ? `<p style="margin:0 0 24px;font-size:15px;line-height:24px;color:#3d3830;">${escapeHtml(input.body)}</p>`
                    : ""
                }
                <a href="${escapeHtml(url)}" style="display:inline-block;background:#022720;color:#ffffff;text-decoration:none;font-size:14px;font-weight:bold;border-radius:12px;padding:12px 20px;">${escapeHtml(cta)}</a>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 28px;border-top:1px solid #efe9e1;font-size:12px;line-height:18px;color:#6b6154;">
                Recibís este mail porque tenés una cuenta en GaiaUGC.
                Podés desactivar los avisos por mail desde <a href="${escapeHtml(settingsUrl)}" style="color:#006b5f;">tu perfil</a>.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = [
    greeting,
    "",
    input.title,
    input.body ?? "",
    "",
    `${cta}: ${url}`,
    "",
    `Podés desactivar los avisos por mail desde tu perfil: ${settingsUrl}`,
  ].join("\n");

  return { subject: input.title, html, text };
}
