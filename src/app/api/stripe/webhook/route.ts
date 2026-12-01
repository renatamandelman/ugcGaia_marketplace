import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { getStripe } from "@/lib/stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  applyCheckoutSession,
  applyFailedInvoice,
  applyPaidInvoice,
  applySubscriptionUpdate,
} from "@/lib/payments";
import { queueEmailDispatch } from "@/lib/email/dispatch";

/**
 * Webhook de Stripe (modo test).
 *
 * Eventos que maneja:
 *  - checkout.session.completed      → carga saldo en una campaña o activa Premium
 *  - invoice.paid                    → renueva Premium cada mes
 *  - invoice.payment_failed          → avisa que no se pudo cobrar la renovación
 *  - customer.subscription.updated   → "cancelar al final del período"
 *  - customer.subscription.deleted   → devuelve la cuenta a free
 *
 * Los RPC son idempotentes: si Stripe reintenta el evento, no duplica nada.
 * Suscribí estos eventos en dashboard.stripe.com → Developers → Webhooks.
 */
export const runtime = "nodejs";

export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json(
      { error: "Falta STRIPE_WEBHOOK_SECRET" },
      { status: 500 }
    );
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "Sin firma" }, { status: 400 });
  }

  const payload = await request.text();
  const stripe = getStripe();

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(payload, signature, secret);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Firma inválida";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  const admin = createAdminClient();

  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
        await applyCheckoutSession(event.data.object, admin);
        break;

      case "invoice.paid":
        await applyPaidInvoice(event.data.object, admin);
        break;

      case "invoice.payment_failed":
        await applyFailedInvoice(event.data.object, admin);
        break;

      case "customer.subscription.updated":
        await applySubscriptionUpdate(event.data.object, admin);
        break;

      case "customer.subscription.deleted": {
        const userId = event.data.object.metadata?.user_id;
        if (!userId) break;
        const { error } = await admin.rpc("deactivate_premium", {
          p_user_id: userId,
        });
        if (error) throw new Error(error.message);
        break;
      }

      default:
        break;
    }
  } catch (error) {
    // 500 → Stripe reintenta el evento.
    const message = error instanceof Error ? error.message : "Error inesperado";
    return NextResponse.json({ error: message }, { status: 500 });
  }

  queueEmailDispatch();
  return NextResponse.json({ received: true });
}
