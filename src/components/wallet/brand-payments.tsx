import { BackLink } from "@/components/navigation/back-link";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { ButtonLink } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { PremiumBadge } from "@/components/ui/premium-badge";
import { formatDeadlineDate, formatMoney } from "@/lib/format";
import { toAccount } from "@/lib/campaign-account";
import type { CampaignStatus, PaymentKind } from "@/lib/db-types";

const paymentKindLabel: Record<PaymentKind, string> = {
  campaign_funding: "Carga de campaña",
  premium: "Premium",
  wallet_topup: "Recarga de wallet (anterior)",
};

/**
 * Vista de pagos de la marca: ya no hay un saldo único, cada campaña tiene
 * su cuenta corriente. Acá se ve el total y el detalle por campaña.
 */
export async function BrandPayments({
  userId,
  premium,
}: {
  userId: string;
  premium: boolean;
}) {
  const supabase = await createClient();

  const [{ data: campaigns }, { data: accounts }, { data: wallet }, { data: payments }] =
    await Promise.all([
      supabase
        .from("campaigns")
        .select("id, title, status, budget_min")
        .eq("brand_id", userId)
        .order("created_at", { ascending: false }),
      supabase.from("campaign_accounts").select("*").eq("brand_id", userId),
      supabase.from("wallets").select("balance").eq("user_id", userId).maybeSingle(),
      supabase
        .from("payments")
        .select("id, kind, amount, refunded_amount, description, campaign_id, paid_at, created_at, status")
        .eq("user_id", userId)
        .eq("status", "paid")
        .order("created_at", { ascending: false })
        .limit(30),
    ]);

  const accountByCampaign = new Map(
    (accounts ?? []).map((row) => [row.campaign_id as string, row])
  );
  const rows = (campaigns ?? []).map((campaign) => ({
    ...campaign,
    account: toAccount(accountByCampaign.get(campaign.id), campaign.id, userId),
  }));

  const totalAvailable = rows.reduce((sum, row) => sum + row.account.available, 0);
  const totalHeld = rows.reduce((sum, row) => sum + row.account.held, 0);
  const totalReleased = rows.reduce((sum, row) => sum + row.account.released, 0);
  const credit = Number(wallet?.balance ?? 0);
  const titleById = new Map(rows.map((row) => [row.id, row.title]));

  return (
    <main className="mx-auto w-full max-w-5xl px-5 py-10 sm:px-8 sm:py-14">
      <BackLink href="/profile" label="Volver al panel" />
      <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-taupe">
            Cuenta de marca
          </p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
            Presupuesto de campañas
            {premium ? <PremiumBadge size="md" /> : null}
          </h1>
          <p className="mt-1.5 max-w-xl text-sm text-taupe">
            Cada campaña tiene su propia cuenta corriente: cargás saldo en la
            campaña y de ahí se retiene el pago de cada creador que aceptás.
          </p>
        </div>
        <ButtonLink href="/premium" variant="secondary" size="sm">
          {premium ? "Gestionar Premium" : "Pasarme a Premium"}
        </ButtonLink>
      </div>

      <section className="mt-8 grid gap-4 sm:grid-cols-3">
        <Total label="Disponible en campañas" value={totalAvailable} />
        <Total label="Retenido en escrow" value={totalHeld} />
        <Total label="Liberado a creadores" value={totalReleased} />
      </section>

      {credit > 0 ? (
        <div className="mt-6 rounded-2xl border border-gold/50 bg-gold/15 px-5 py-4 text-sm text-ink">
          <p className="font-semibold">Tenés {formatMoney(credit)} de saldo a favor</p>
          <p className="mt-1 text-taupe">
            Es el saldo de tu wallet anterior. Entrá al estado de cuenta de una
            campaña y usá “Saldo a favor” para pasarlo.
          </p>
        </div>
      ) : null}

      <h2 className="mt-10 text-sm font-bold uppercase tracking-wider text-taupe">
        Presupuesto por campaña
      </h2>
      {rows.length === 0 ? (
        <div className="mt-3 rounded-2xl border border-dashed border-bone bg-white p-8 text-center">
          <p className="text-sm font-semibold text-ink">Todavía no tenés campañas</p>
          <p className="mt-1 text-sm text-taupe">
            Creá un brief y cargale saldo para empezar a contratar creadores.
          </p>
          <div className="mt-4">
            <ButtonLink href="/campaigns/new" size="sm">
              Crear brief
            </ButtonLink>
          </div>
        </div>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-2xl border border-bone bg-white">
          <table className="w-full min-w-[620px] text-sm">
            <thead className="bg-paper text-left text-xs uppercase tracking-wide text-taupe">
              <tr>
                <th className="px-4 py-3 font-semibold">Campaña</th>
                <th className="px-4 py-3 text-right font-semibold">Disponible</th>
                <th className="px-4 py-3 text-right font-semibold">Retenido</th>
                <th className="px-4 py-3 text-right font-semibold">Liberado</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-bone/60">
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-ink">{row.title}</p>
                    <div className="mt-1">
                      <StatusBadge status={row.status as CampaignStatus} />
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-bold text-ink">
                    {formatMoney(row.account.available)}
                  </td>
                  <td className="px-4 py-3 text-right text-taupe">
                    {formatMoney(row.account.held)}
                  </td>
                  <td className="px-4 py-3 text-right text-taupe">
                    {formatMoney(row.account.released)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      href={`/campaigns/${row.id}/account`}
                      className="whitespace-nowrap rounded-lg bg-brand/10 px-3 py-1.5 text-xs font-semibold text-brand transition-colors hover:bg-brand/20"
                    >
                      Estado de cuenta →
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 className="mt-10 text-sm font-bold uppercase tracking-wider text-taupe">
        Historial de pagos con tarjeta
      </h2>
      {(payments ?? []).length === 0 ? (
        <p className="mt-3 rounded-2xl border border-dashed border-bone bg-paper p-5 text-sm text-taupe">
          Todavía no hiciste pagos.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-bone/60 overflow-hidden rounded-2xl border border-bone bg-white">
          {(payments ?? []).map((payment) => {
            const refunded = Number(payment.refunded_amount ?? 0);
            const campaignTitle = payment.campaign_id
              ? titleById.get(payment.campaign_id as string)
              : null;
            return (
              <li
                key={payment.id}
                className="flex items-center justify-between gap-4 px-5 py-3.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">
                    {paymentKindLabel[payment.kind as PaymentKind] ?? payment.kind}
                    {campaignTitle ? ` · ${campaignTitle}` : ""}
                  </p>
                  <p className="text-xs text-taupe">
                    {formatDeadlineDate(
                      String(payment.paid_at ?? payment.created_at).slice(0, 10)
                    )}
                    {refunded > 0 ? ` · ${formatMoney(refunded)} reembolsados` : ""}
                  </p>
                </div>
                <span className="shrink-0 text-sm font-bold text-ink">
                  {formatMoney(Number(payment.amount))}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}

function Total({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl border border-bone bg-white p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wider text-taupe">{label}</p>
      <p className="mt-2 text-2xl font-bold tracking-tight text-ink">{formatMoney(value)}</p>
    </div>
  );
}
