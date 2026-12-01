"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { subscriptionCancelAt } from "@/lib/payments";
import { queueEmailDispatch } from "@/lib/email/dispatch";
import { getStripe, isStripeConfigured } from "@/lib/stripe";
import { siteUrl } from "@/lib/site-url";
import { PREMIUM_MONTHLY_USD, isPremium } from "@/lib/premium";

export interface PremiumState {
  error?: string;
}

/**
 * Crea un Checkout Session de suscripción mensual (modo test).
 * El plan se activa en el webhook / sync, no acá.
 */
export async function startPremiumCheckout(): Promise<PremiumState> {
  if (!isStripeConfigured()) {
    return {
      error:
        "Stripe no está configurado. Falta STRIPE_SECRET_KEY en las variables de entorno.",
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("plan, premium_until")
    .eq("id", user.id)
    .maybeSingle();

  if (isPremium(profile)) {
    return { error: "Ya tenés una cuenta Premium activa." };
  }

  const stripe = getStripe();
  const base = siteUrl();

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: PREMIUM_MONTHLY_USD * 100,
          recurring: { interval: "month" },
          product_data: {
            name: "GaiaUGC Premium — mensual",
            description:
              "Badge Premium y tus campañas destacadas primero en el feed.",
          },
        },
      },
    ],
    client_reference_id: user.id,
    metadata: {
      kind: "premium",
      user_id: user.id,
      amount: String(PREMIUM_MONTHLY_USD),
    },
    subscription_data: {
      metadata: {
        kind: "premium",
        user_id: user.id,
      },
    },
    success_url: `${base}/premium?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/premium?canceled=1`,
  });

  if (!session.url) {
    return { error: "Stripe no devolvió una URL de pago. Intentá de nuevo." };
  }

  redirect(session.url);
}

export interface SubscriptionActionState {
  error?: string;
  ok?: string;
}

/** Busca la suscripción de Stripe del usuario (perfil o último pago Premium). */
async function findSubscriptionId(userId: string): Promise<string | null> {
  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("premium_subscription_id")
    .eq("id", userId)
    .maybeSingle();

  if (profile?.premium_subscription_id) return profile.premium_subscription_id;

  const { data: payment } = await admin
    .from("payments")
    .select("stripe_subscription_id")
    .eq("user_id", userId)
    .eq("kind", "premium")
    .not("stripe_subscription_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  return payment?.stripe_subscription_id ?? null;
}

/**
 * Cancela o reactiva la renovación automática de Premium.
 * Cancelar no corta el plan: sigue activo hasta el final del período pago.
 */
async function setCancelAtPeriodEnd(cancel: boolean): Promise<SubscriptionActionState> {
  if (!isStripeConfigured()) {
    return { error: "Stripe no está configurado. Falta STRIPE_SECRET_KEY." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const subscriptionId = await findSubscriptionId(user.id);
  if (!subscriptionId) {
    return { error: "No encontramos tu suscripción en Stripe." };
  }

  try {
    const subscription = await getStripe().subscriptions.update(subscriptionId, {
      cancel_at_period_end: cancel,
    });
    // El webhook también lo hace; acá lo aplicamos para verlo al instante.
    const { error } = await createAdminClient().rpc("set_premium_cancel_at", {
      p_user_id: user.id,
      p_cancel_at: subscriptionCancelAt(subscription),
    });
    if (error) return { error: error.message };
  } catch (stripeError) {
    return {
      error:
        stripeError instanceof Error
          ? `Stripe: ${stripeError.message}`
          : "Stripe rechazó el cambio.",
    };
  }

  queueEmailDispatch();
  revalidatePath("/premium");
  return {
    ok: cancel
      ? "Listo: no se te va a cobrar más. Seguís siendo Premium hasta el final del período."
      : "Reactivaste la renovación automática.",
  };
}

export async function cancelPremium(): Promise<SubscriptionActionState> {
  return setCancelAtPeriodEnd(true);
}

export async function reactivatePremium(): Promise<SubscriptionActionState> {
  return setCancelAtPeriodEnd(false);
}
