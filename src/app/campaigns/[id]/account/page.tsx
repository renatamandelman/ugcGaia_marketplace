import { BackLink } from "@/components/navigation/back-link";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { syncCheckoutSession } from "@/lib/payments";
import { queueEmailDispatch } from "@/lib/email/dispatch";
import { formatDeadlineDate, formatMoney } from "@/lib/format";
import {
  fundingPresets,
  toAccount,
  transactionKindLabel,
} from "@/lib/campaign-account";
import {
  FundCampaignForm,
  RefundToCardForm,
  TransferFundsForm,
  UseCreditForm,
} from "@/components/campaign-account/account-forms";
import { StatusBadge } from "@/components/ui/badge";
import { LifeBuoyIcon, WalletIcon } from "@/components/ui/icons";
import { cn } from "@/components/ui/utils";
import type { CampaignTransactionRow } from "@/lib/db-types";

export const metadata: Metadata = { title: "Estado de cuenta de la campaña" };

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default async function CampaignAccountPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: campaign } = await supabase
    .from("campaigns")
    .select("id, title, status, brand_id, budget_min, budget_max")
    .eq("id", id)
    .maybeSingle();

  if (!campaign) notFound();
  if (campaign.brand_id !== user.id) redirect(`/campaigns/${id}`);

  // Fallback del webhook al volver de Stripe (en local el webhook no llega).
  const sessionId = typeof query.session_id === "string" ? query.session_id : null;
  let justFunded: number | null = null;
  let syncError: string | null = null;
  if (sessionId) {
    try {
      const synced = await syncCheckoutSession(sessionId, user.id);
      if (synced?.kind === "campaign_funding") {
        justFunded = synced.amount;
        if (!synced.alreadyProcessed) queueEmailDispatch();
      }
    } catch (error) {
      syncError = error instanceof Error ? error.message : "No pudimos acreditar el pago.";
    }
  }
  const canceled = query.canceled === "1";

  const [
    { data: accountRow },
    { data: transactionRows },
    { data: payments },
    { data: otherCampaigns },
    { data: wallet },
  ] = await Promise.all([
    supabase.from("campaign_accounts").select("*").eq("campaign_id", id).maybeSingle(),
    supabase
      .from("campaign_transactions")
      .select("*")
      .eq("campaign_id", id)
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("payments")
      .select("amount, refunded_amount, stripe_payment_intent")
      .eq("campaign_id", id)
      .eq("kind", "campaign_funding")
      .eq("status", "paid"),
    supabase
      .from("campaigns")
      .select("id, title")
      .eq("brand_id", user.id)
      .neq("id", id)
      .order("created_at", { ascending: false }),
    supabase.from("wallets").select("balance").eq("user_id", user.id).maybeSingle(),
  ]);

  const account = toAccount(accountRow, campaign.id, user.id);
  const transactions = (transactionRows ?? []) as CampaignTransactionRow[];
  const cardRefundable = (payments ?? [])
    .filter((payment) => payment.stripe_payment_intent)
    .reduce(
      (sum, payment) => sum + Number(payment.amount) - Number(payment.refunded_amount ?? 0),
      0
    );
  const maxRefundable = Math.max(0, Math.min(account.available, cardRefundable));
  const credit = Number(wallet?.balance ?? 0);
  const budgetMin = Number(campaign.budget_min);

  return (
    <main className="mx-auto w-full max-w-6xl px-5 py-10 sm:px-8 sm:py-14">
      <BackLink href={`/campaigns/${campaign.id}`} label="Volver al brief" />

      <header className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-taupe">
            Estado de cuenta
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
            {campaign.title}
          </h1>
          <div className="mt-2 flex items-center gap-2">
            <StatusBadge status={campaign.status} />
            <span className="text-xs text-taupe">
              Cada campaña tiene su propio saldo: lo que cargás acá solo paga
              colaboraciones de este brief.
            </span>
          </div>
        </div>
      </header>

      {query.created === "1" ? (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand/20 bg-brand/10 px-4 py-3.5 text-sm text-brand">
          <p>
            <strong>¡Tu brief ya está publicado!</strong> Cargale presupuesto ahora o
            hacelo cuando quieras aceptar a un creador.
          </p>
          <Link href={`/campaigns/${campaign.id}`} className="font-semibold underline underline-offset-2">
            Ver el brief
          </Link>
        </div>
      ) : null}
      {justFunded !== null ? (
        <div className="mt-6 rounded-2xl border border-brand/20 bg-brand/10 px-4 py-3.5 text-sm font-semibold text-brand">
          ¡Listo! Acreditamos {formatMoney(justFunded)} en esta campaña.
        </div>
      ) : null}
      {canceled ? (
        <div className="mt-6 rounded-2xl border border-bone bg-paper-deep px-4 py-3.5 text-sm text-taupe">
          Cancelaste el pago. No se hizo ningún cargo.
        </div>
      ) : null}
      {syncError ? (
        <div className="mt-6 rounded-2xl border border-red-200 bg-red-50 px-4 py-3.5 text-sm font-medium text-red-700">
          El pago se registró en Stripe pero no pudimos acreditarlo: {syncError}
        </div>
      ) : null}

      <section className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Summary
          label="Disponible"
          value={account.available}
          detail="Para aceptar nuevas postulaciones"
          highlight
        />
        <Summary
          label="Retenido en escrow"
          value={account.held}
          detail="Colaboraciones en curso"
        />
        <Summary
          label="Liberado a creadores"
          value={account.released}
          detail="Entregas aprobadas (incluye 6% Gaia)"
        />
        <Summary
          label="Total cargado"
          value={account.deposited}
          detail={
            account.refunded_out > 0
              ? `${formatMoney(account.refunded_out)} reembolsados a la tarjeta`
              : "Cargas y transferencias recibidas"
          }
        />
      </section>

      {account.available < budgetMin ? (
        <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Para aceptar una postulación necesitás al menos{" "}
          <strong>{formatMoney(budgetMin)}</strong> disponibles (el presupuesto
          mínimo por creador).
        </p>
      ) : null}

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_360px]">
        <section className="order-2 lg:order-1">
          <h2 className="text-sm font-bold uppercase tracking-wider text-taupe">
            Movimientos
          </h2>

          {transactions.length === 0 ? (
            <p className="mt-3 rounded-2xl border border-dashed border-bone bg-paper p-6 text-sm text-taupe">
              Todavía no hay movimientos. Cargá saldo para empezar a aceptar
              postulaciones de esta campaña.
            </p>
          ) : (
            <div className="mt-3 overflow-x-auto rounded-2xl border border-bone bg-white">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="bg-paper text-left text-xs uppercase tracking-wide text-taupe">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Fecha</th>
                    <th className="px-4 py-3 font-semibold">Concepto</th>
                    <th className="px-4 py-3 text-right font-semibold">Movimiento</th>
                    <th className="px-4 py-3 text-right font-semibold">Disponible</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-bone/60">
                  {transactions.map((tx) => {
                    const delta = Number(tx.available_delta);
                    const heldDelta = Number(tx.held_delta);
                    return (
                      <tr key={tx.id}>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-taupe">
                          {formatDateTime(tx.created_at)}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-ink">
                            {transactionKindLabel[tx.kind] ?? tx.kind}
                          </p>
                          {tx.description ? (
                            <p className="text-xs text-taupe">{tx.description}</p>
                          ) : null}
                          {tx.collaboration_id ? (
                            <Link
                              href={`/collaborations/${tx.collaboration_id}`}
                              className="text-xs font-semibold text-brand hover:text-brand-deep"
                            >
                              Ver colaboración →
                            </Link>
                          ) : null}
                        </td>
                        <td
                          className={cn(
                            "whitespace-nowrap px-4 py-3 text-right font-bold",
                            delta > 0
                              ? "text-brand"
                              : delta < 0
                                ? "text-clay"
                                : "text-taupe"
                          )}
                        >
                          {delta !== 0
                            ? `${delta > 0 ? "+" : "−"}${formatMoney(Math.abs(delta))}`
                            : formatMoney(Number(tx.amount))}
                          {heldDelta !== 0 ? (
                            <span className="block text-[11px] font-medium text-taupe">
                              escrow {heldDelta > 0 ? "+" : "−"}
                              {formatMoney(Math.abs(heldDelta))}
                            </span>
                          ) : null}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-semibold text-ink">
                          {formatMoney(Number(tx.available_after))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-2 text-[11px] text-taupe">
            Última actualización: {formatDeadlineDate(account.updated_at.slice(0, 10))}
          </p>
        </section>

        <aside className="order-1 space-y-4 lg:order-2">
          <Panel title="Cargar saldo" subtitle="Pago con tarjeta vía Stripe (modo prueba).">
            <FundCampaignForm
              campaignId={campaign.id}
              presets={fundingPresets(budgetMin)}
            />
          </Panel>

          {credit > 0 ? (
            <Panel
              title="Saldo a favor"
              subtitle={`Tenés ${formatMoney(credit)} de tu wallet anterior. Pasalo a esta campaña.`}
            >
              <UseCreditForm campaignId={campaign.id} credit={credit} />
            </Panel>
          ) : null}

          {account.available > 0 ? (
            <>
              <Panel
                title="Mover a otra campaña"
                subtitle={`Disponible: ${formatMoney(account.available)}`}
              >
                <TransferFundsForm
                  campaignId={campaign.id}
                  available={account.available}
                  campaigns={(otherCampaigns ?? []) as { id: string; title: string }[]}
                />
              </Panel>

              {maxRefundable > 0 ? (
                <Panel
                  title="Reembolsar a la tarjeta"
                  subtitle="Devolvé lo que no vayas a usar. Solo se reembolsa lo que se cargó con tarjeta en esta campaña."
                >
                  <RefundToCardForm
                    campaignId={campaign.id}
                    maxRefundable={Math.round(maxRefundable * 100) / 100}
                  />
                </Panel>
              ) : null}
            </>
          ) : null}

          <Link
            href={`/support?campaign=${campaign.id}&category=payments`}
            className="flex items-center justify-center gap-2 rounded-2xl border border-bone bg-white p-3 text-sm font-medium text-taupe shadow-sm transition-colors hover:text-ink"
          >
            <LifeBuoyIcon width={16} height={16} />
            ¿Dudas con un pago? Escribile a soporte
          </Link>
        </aside>
      </div>
    </main>
  );
}

function Summary({
  label,
  value,
  detail,
  highlight = false,
}: {
  label: string;
  value: number;
  detail: string;
  highlight?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-2xl border bg-white p-5 shadow-sm",
        highlight ? "border-brand/40 ring-1 ring-brand/20" : "border-bone"
      )}
    >
      <div className="flex items-center justify-between text-taupe">
        <span className="text-xs font-semibold uppercase tracking-wider">{label}</span>
        {highlight ? <WalletIcon width={16} height={16} /> : null}
      </div>
      <p className="mt-2 text-2xl font-bold tracking-tight text-ink">
        {formatMoney(value)}
      </p>
      <p className="mt-1 text-xs text-taupe">{detail}</p>
    </div>
  );
}

function Panel({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-3xl border border-bone bg-white p-6 shadow-sm">
      <h2 className="text-base font-bold text-ink">{title}</h2>
      <p className="mt-1 mb-4 text-xs leading-5 text-taupe">{subtitle}</p>
      {children}
    </div>
  );
}
