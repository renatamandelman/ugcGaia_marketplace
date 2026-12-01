import type Stripe from "stripe";
import { getStripe, isStripeConfigured } from "@/lib/stripe";
import { createAdminClient } from "@/lib/supabase/admin";

export interface SyncedPayment {
  kind: "wallet_topup" | "premium" | "campaign_funding";
  amount: number;
  campaignId?: string;
  alreadyProcessed: boolean;
}

type AdminClient = ReturnType<typeof createAdminClient>;

function idOf(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

/**
 * Aplica un Checkout Session pago en la base. Lo usan el webhook y el sync
 * al volver de Stripe. Todos los RPC son idempotentes por session: si los
 * dos llegan, el segundo no acredita de nuevo.
 */
export async function applyCheckoutSession(
  session: Stripe.Checkout.Session,
  admin: AdminClient = createAdminClient()
): Promise<SyncedPayment | null> {
  if (session.payment_status !== "paid") return null;

  const kind = session.metadata?.kind;
  const userId = session.metadata?.user_id;
  const amount = Number(session.metadata?.amount ?? 0);
  if (!kind || !userId) return null;

  if (kind === "campaign_funding") {
    const campaignId = session.metadata?.campaign_id;
    if (!campaignId) return null;

    const { data, error } = await admin.rpc("process_campaign_funding", {
      p_session_id: session.id,
      p_user_id: userId,
      p_campaign_id: campaignId,
      p_amount: amount,
      p_payment_intent: idOf(session.payment_intent),
    });
    if (error) throw new Error(error.message);
    return { kind, amount, campaignId, alreadyProcessed: data === false };
  }

  if (kind === "premium") {
    const { data, error } = await admin.rpc("activate_premium", {
      p_session_id: session.id,
      p_user_id: userId,
      p_amount: amount,
      p_subscription_id: idOf(session.subscription),
    });
    if (error) throw new Error(error.message);
    return { kind, amount, alreadyProcessed: data === false };
  }

  // Recargas de wallet viejas (antes de la cuenta por campaña): se siguen
  // acreditando si una session quedó pendiente, pero ya no se crean nuevas.
  if (kind === "wallet_topup") {
    const { data, error } = await admin.rpc("process_wallet_topup", {
      p_session_id: session.id,
      p_user_id: userId,
      p_amount: amount,
    });
    if (error) throw new Error(error.message);
    return { kind, amount, alreadyProcessed: data === false };
  }

  return null;
}

/**
 * Sincroniza un Checkout Session al volver de Stripe.
 *
 * El webhook es la fuente de verdad, pero en local (sin `stripe listen`) el
 * webhook no llega. Esto lee la session de la API y aplica el mismo RPC.
 * Seguridad: valida que la session pertenezca a `userId`.
 */
export async function syncCheckoutSession(
  sessionId: string,
  userId: string
): Promise<SyncedPayment | null> {
  if (!isStripeConfigured()) return null;
  if (!sessionId.startsWith("cs_")) return null;

  let session: Stripe.Checkout.Session;
  try {
    session = await getStripe().checkout.sessions.retrieve(sessionId);
  } catch {
    return null;
  }

  if (session.metadata?.user_id !== userId) return null;
  return applyCheckoutSession(session);
}

/** user_id que guardamos en la metadata de la suscripción al crearla. */
function subscriptionUserId(
  metadata: Stripe.Metadata | null | undefined
): string | null {
  return metadata?.user_id ?? null;
}

/** invoice.paid: renueva Premium en cada ciclo mensual. */
export async function applyPaidInvoice(
  invoice: Stripe.Invoice,
  admin: AdminClient = createAdminClient()
): Promise<void> {
  // El primer cobro lo procesa checkout.session.completed (activate_premium).
  if (invoice.billing_reason !== "subscription_cycle") return;

  const details = invoice.parent?.subscription_details;
  const userId = subscriptionUserId(details?.metadata);
  const subscriptionId = idOf(details?.subscription ?? null);
  if (!userId || !subscriptionId || !invoice.id) return;

  const periodEnd = invoice.lines?.data?.[0]?.period?.end ?? invoice.period_end;

  const { error } = await admin.rpc("renew_premium", {
    p_invoice_id: invoice.id,
    p_user_id: userId,
    p_amount: (invoice.amount_paid ?? 0) / 100,
    p_subscription_id: subscriptionId,
    p_period_end: new Date(periodEnd * 1000).toISOString(),
  });
  if (error) throw new Error(error.message);
}

/** invoice.payment_failed: avisa que no se pudo cobrar la renovación. */
export async function applyFailedInvoice(
  invoice: Stripe.Invoice,
  admin: AdminClient = createAdminClient()
): Promise<void> {
  const userId = subscriptionUserId(invoice.parent?.subscription_details?.metadata);
  if (!userId) return;

  const { error } = await admin.rpc("notify", {
    p_user_id: userId,
    p_type: "premium_payment_failed",
    p_title: "No pudimos cobrar tu Premium",
    p_body:
      "Stripe rechazó el cobro de la renovación. Actualizá tu tarjeta para no perder los beneficios.",
    p_link: "/premium",
  });
  if (error) throw new Error(error.message);
}

/** Fecha en la que termina la suscripción si está programada para cancelarse. */
export function subscriptionCancelAt(subscription: Stripe.Subscription): string | null {
  if (subscription.cancel_at) {
    return new Date(subscription.cancel_at * 1000).toISOString();
  }
  if (subscription.cancel_at_period_end) {
    const end = subscription.items?.data?.[0]?.current_period_end;
    return end ? new Date(end * 1000).toISOString() : null;
  }
  return null;
}

/** customer.subscription.updated: refleja "cancelar al final del período" en el perfil. */
export async function applySubscriptionUpdate(
  subscription: Stripe.Subscription,
  admin: AdminClient = createAdminClient()
): Promise<void> {
  const userId = subscriptionUserId(subscription.metadata);
  if (!userId) return;

  const { error } = await admin.rpc("set_premium_cancel_at", {
    p_user_id: userId,
    p_cancel_at: subscriptionCancelAt(subscription),
  });
  if (error) throw new Error(error.message);
}
