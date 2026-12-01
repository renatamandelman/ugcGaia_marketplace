"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStripe, isStripeConfigured } from "@/lib/stripe";
import { siteUrl } from "@/lib/site-url";
import { queueEmailDispatch } from "@/lib/email/dispatch";
import { FUNDING_MAX_USD, FUNDING_MIN_USD } from "@/lib/campaign-account";

export interface AccountFormState {
  error?: string;
  ok?: string;
}

function parseAmount(raw: FormDataEntryValue | null): number | null {
  const value = Number(String(raw ?? "").replace(",", ".").trim());
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(value * 100) / 100;
}

/** Usuario logueado + campaña propia. Corta con redirect si no hay sesión. */
async function requireOwnedCampaign(campaignId: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: campaign } = await supabase
    .from("campaigns")
    .select("id, title, brand_id")
    .eq("id", campaignId)
    .maybeSingle();

  if (!campaign || campaign.brand_id !== user.id) {
    return { supabase, user, campaign: null };
  }

  return { supabase, user, campaign };
}

function revalidateAccount(campaignId: string) {
  revalidatePath(`/campaigns/${campaignId}/account`);
  revalidatePath("/wallet");
  revalidatePath("/profile");
}

/**
 * Carga saldo en UNA campaña con Stripe Checkout (modo test).
 * El saldo no se acredita acá: lo acredita el webhook (o el sync al volver)
 * con process_campaign_funding, que es idempotente.
 */
export async function startCampaignFunding(
  _prev: AccountFormState,
  formData: FormData
): Promise<AccountFormState> {
  if (!isStripeConfigured()) {
    return { error: "Stripe no está configurado. Falta STRIPE_SECRET_KEY." };
  }

  const campaignId = String(formData.get("campaignId") ?? "");
  const amount = parseAmount(formData.get("amount"));

  if (amount === null) return { error: "Ingresá un monto válido." };
  if (amount < FUNDING_MIN_USD || amount > FUNDING_MAX_USD) {
    return {
      error: `El monto tiene que estar entre USD ${FUNDING_MIN_USD} y USD ${FUNDING_MAX_USD}.`,
    };
  }

  const { user, campaign } = await requireOwnedCampaign(campaignId);
  if (!campaign) return { error: "Solo podés cargar saldo en tus propias campañas." };

  const stripe = getStripe();
  const base = siteUrl();

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: Math.round(amount * 100),
          product_data: {
            name: `Saldo de campaña — ${campaign.title}`.slice(0, 250),
            description: `Fondos para pagar colaboraciones con escrow (USD ${amount.toFixed(2)})`,
          },
        },
      },
    ],
    client_reference_id: user.id,
    metadata: {
      kind: "campaign_funding",
      user_id: user.id,
      campaign_id: campaign.id,
      amount: amount.toFixed(2),
    },
    payment_intent_data: {
      metadata: { kind: "campaign_funding", campaign_id: campaign.id, user_id: user.id },
    },
    success_url: `${base}/campaigns/${campaign.id}/account?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/campaigns/${campaign.id}/account?canceled=1`,
  });

  if (!session.url) {
    return { error: "Stripe no devolvió una URL de pago. Intentá de nuevo." };
  }

  redirect(session.url);
}

/** Mueve saldo disponible de esta campaña a otra de la misma marca. */
export async function transferFunds(
  _prev: AccountFormState,
  formData: FormData
): Promise<AccountFormState> {
  const fromId = String(formData.get("campaignId") ?? "");
  const toId = String(formData.get("toCampaignId") ?? "");
  const amount = parseAmount(formData.get("amount"));

  if (!toId) return { error: "Elegí a qué campaña mover el saldo." };
  if (amount === null) return { error: "Ingresá un monto válido." };

  const { supabase, campaign } = await requireOwnedCampaign(fromId);
  if (!campaign) return { error: "Solo podés mover saldo de tus campañas." };

  const { error } = await supabase.rpc("transfer_campaign_funds", {
    p_from_campaign: fromId,
    p_to_campaign: toId,
    p_amount: amount,
  });

  if (error) return { error: error.message };

  revalidateAccount(fromId);
  revalidatePath(`/campaigns/${toId}/account`);
  return { ok: `Moviste USD ${amount.toFixed(2)} a la otra campaña.` };
}

/** Pasa saldo a favor (wallet vieja de la marca) a esta campaña. */
export async function applyBrandCredit(
  _prev: AccountFormState,
  formData: FormData
): Promise<AccountFormState> {
  const campaignId = String(formData.get("campaignId") ?? "");
  const amount = parseAmount(formData.get("amount"));

  if (amount === null) return { error: "Ingresá un monto válido." };

  const { supabase, campaign } = await requireOwnedCampaign(campaignId);
  if (!campaign) return { error: "Solo podés cargar saldo en tus campañas." };

  const { error } = await supabase.rpc("use_brand_credit", {
    p_campaign_id: campaignId,
    p_amount: amount,
  });

  if (error) return { error: error.message };

  revalidateAccount(campaignId);
  return { ok: `Pasaste USD ${amount.toFixed(2)} de tu saldo a favor a la campaña.` };
}

/**
 * Devuelve saldo disponible a la tarjeta con la que se cargó.
 *
 * Recorre los pagos de la campaña del más nuevo al más viejo. Por cada uno:
 *  1) reserva en la base (descuenta el saldo) — si no hay saldo, corta acá
 *  2) pide el refund a Stripe (idempotency key = id del movimiento)
 *  3) confirma, o revierte el descuento si Stripe lo rechazó
 * Así nunca se reembolsa plata que la campaña ya no tiene.
 */
export async function refundToCard(
  _prev: AccountFormState,
  formData: FormData
): Promise<AccountFormState> {
  if (!isStripeConfigured()) {
    return { error: "Stripe no está configurado. Falta STRIPE_SECRET_KEY." };
  }

  const campaignId = String(formData.get("campaignId") ?? "");
  const amount = parseAmount(formData.get("amount"));
  if (amount === null) return { error: "Ingresá un monto válido." };

  const { user, campaign } = await requireOwnedCampaign(campaignId);
  if (!campaign) return { error: "Solo podés reembolsar saldo de tus campañas." };

  const admin = createAdminClient();
  const { data: payments } = await admin
    .from("payments")
    .select("id, amount, refunded_amount, stripe_payment_intent")
    .eq("campaign_id", campaignId)
    .eq("user_id", user.id)
    .eq("kind", "campaign_funding")
    .eq("status", "paid")
    .order("created_at", { ascending: false });

  const refundable = (payments ?? [])
    .map((payment) => ({
      id: payment.id as string,
      intent: payment.stripe_payment_intent as string | null,
      left:
        Math.round((Number(payment.amount) - Number(payment.refunded_amount ?? 0)) * 100) /
        100,
    }))
    .filter((payment) => payment.intent && payment.left > 0);

  const totalRefundable = refundable.reduce((sum, payment) => sum + payment.left, 0);
  if (totalRefundable <= 0) {
    return {
      error:
        "Esta campaña no tiene cargas con tarjeta para reembolsar. El saldo transferido o migrado se puede mover a otra campaña.",
    };
  }
  if (amount > totalRefundable + 0.001) {
    return {
      error: `Podés reembolsar hasta USD ${totalRefundable.toFixed(2)} a la tarjeta (lo que se cargó con Stripe en esta campaña).`,
    };
  }

  const stripe = getStripe();
  let remaining = amount;
  let refunded = 0;

  for (const payment of refundable) {
    if (remaining <= 0) break;
    const chunk = Math.min(remaining, payment.left);

    const { data: txId, error: reserveError } = await admin.rpc("card_refund_reserve", {
      p_user_id: user.id,
      p_payment_id: payment.id,
      p_amount: chunk,
    });

    if (reserveError || !txId) {
      return {
        error: refunded > 0
          ? `Reembolsamos USD ${refunded.toFixed(2)}, pero el resto falló: ${reserveError?.message}`
          : reserveError?.message ?? "No se pudo reservar el reembolso.",
      };
    }

    try {
      const refund = await stripe.refunds.create(
        {
          payment_intent: payment.intent as string,
          amount: Math.round(chunk * 100),
          metadata: { campaign_id: campaignId, transaction_id: String(txId) },
        },
        { idempotencyKey: `card-refund-${txId}` }
      );
      await admin.rpc("card_refund_confirm", {
        p_transaction_id: txId,
        p_refund_id: refund.id,
      });
      refunded += chunk;
      remaining = Math.round((remaining - chunk) * 100) / 100;
    } catch (stripeError) {
      const message =
        stripeError instanceof Error ? stripeError.message : "Stripe rechazó el reembolso";
      await admin.rpc("card_refund_revert", {
        p_transaction_id: txId,
        p_error: message,
      });
      revalidateAccount(campaignId);
      return {
        error: refunded > 0
          ? `Reembolsamos USD ${refunded.toFixed(2)}; el resto lo rechazó Stripe: ${message}`
          : `Stripe rechazó el reembolso: ${message}`,
      };
    }
  }

  queueEmailDispatch();
  revalidateAccount(campaignId);
  return {
    ok: `Reembolsamos USD ${refunded.toFixed(2)} a tu tarjeta. Puede tardar de 5 a 10 días hábiles en verse.`,
  };
}
