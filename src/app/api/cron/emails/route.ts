import { NextResponse } from "next/server";
import { dispatchPendingEmails, isEmailConfigured } from "@/lib/email/dispatch";

/**
 * Reintenta los mails pendientes o fallidos de la cola.
 *
 * Lo llama el cron de Vercel (vercel.json) o cualquier scheduler externo
 * con el header `Authorization: Bearer $CRON_SECRET`.
 */
export const runtime = "nodejs";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "Falta CRON_SECRET" }, { status: 500 });
  }

  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  if (!isEmailConfigured()) {
    return NextResponse.json({ error: "Falta RESEND_API_KEY" }, { status: 500 });
  }

  const result = await dispatchPendingEmails(50);
  return NextResponse.json(result);
}
