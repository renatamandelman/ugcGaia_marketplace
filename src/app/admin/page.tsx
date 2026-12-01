import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { formatMoney } from "@/lib/format";

/** Fecha ISO de hace N días (fuera del componente: Date.now no es puro). */
function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 24 * 3600 * 1000).toISOString();
}

export default async function AdminOverviewPage() {
  const { admin } = await requireAdmin();

  const [
    { data: profiles },
    { data: campaigns },
    { data: collaborations },
    { data: accounts },
    { data: payments },
    { data: withdrawals },
    { count: openDisputes },
    { data: emailRows },
    { count: supportPending },
  ] = await Promise.all([
    admin.from("profiles").select("role, plan, suspended_at"),
    admin.from("campaigns").select("status, hidden_at"),
    admin.from("collaborations").select("status, payment_status, amount, commission_amount"),
    admin.from("campaign_accounts").select("available, held"),
    admin.from("payments").select("kind, amount, refunded_amount").eq("status", "paid"),
    admin.from("withdrawals").select("status, amount"),
    admin.from("disputes").select("id", { count: "exact", head: true }).eq("status", "open"),
    admin
      .from("notifications")
      .select("email_status")
      .gte("created_at", daysAgoIso(7)),
    admin
      .from("support_tickets")
      .select("id", { count: "exact", head: true })
      .eq("status", "open"),
  ]);

  const sum = <T,>(rows: T[] | null, pick: (row: T) => number) =>
    (rows ?? []).reduce((total, row) => total + pick(row), 0);

  const creators = (profiles ?? []).filter((p) => p.role === "creator").length;
  const brands = (profiles ?? []).filter((p) => p.role === "brand").length;
  const suspended = (profiles ?? []).filter((p) => p.suspended_at).length;
  const premium = (profiles ?? []).filter((p) => p.plan === "premium").length;

  const openCampaigns = (campaigns ?? []).filter((c) => c.status === "open" && !c.hidden_at).length;
  const hiddenCampaigns = (campaigns ?? []).filter((c) => c.hidden_at).length;

  const released = (collaborations ?? []).filter((c) => c.payment_status === "released");
  const activeCollabs = (collaborations ?? []).filter(
    (c) => c.status !== "approved" && c.status !== "cancelled"
  ).length;
  const gmv = sum(released, (c) => Number(c.amount));
  const commission = sum(released, (c) => Number(c.commission_amount));

  const held = sum(accounts, (a) => Number(a.held));
  const available = sum(accounts, (a) => Number(a.available));

  const fundingTotal = sum(
    (payments ?? []).filter((p) => p.kind === "campaign_funding"),
    (p) => Number(p.amount) - Number(p.refunded_amount ?? 0)
  );
  const premiumRevenue = sum(
    (payments ?? []).filter((p) => p.kind === "premium"),
    (p) => Number(p.amount)
  );

  const pendingWithdrawals = (withdrawals ?? []).filter((w) => w.status === "pending");
  const emailsSent = (emailRows ?? []).filter((n) => n.email_status === "sent").length;
  const emailsFailed = (emailRows ?? []).filter((n) => n.email_status === "failed").length;

  return (
    <div className="space-y-8">
      {(openDisputes ?? 0) > 0 || pendingWithdrawals.length > 0 || (supportPending ?? 0) > 0 ? (
        <section className="grid gap-3 sm:grid-cols-3">
          {(supportPending ?? 0) > 0 ? (
            <Link
              href="/admin/support"
              className="rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900 transition-colors hover:bg-sky-100"
            >
              <strong>{supportPending} pedido{supportPending === 1 ? "" : "s"} de soporte</strong>{" "}
              esperando respuesta. Responder →
            </Link>
          ) : null}
          {(openDisputes ?? 0) > 0 ? (
            <Link
              href="/admin/disputes"
              className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 transition-colors hover:bg-amber-100"
            >
              <strong>{openDisputes} disputa{openDisputes === 1 ? "" : "s"} abierta{openDisputes === 1 ? "" : "s"}</strong>{" "}
              con pagos congelados. Resolver →
            </Link>
          ) : null}
          {pendingWithdrawals.length > 0 ? (
            <Link
              href="/admin/withdrawals"
              className="rounded-2xl border border-bone bg-white p-4 text-sm text-ink transition-colors hover:bg-paper"
            >
              <strong>{pendingWithdrawals.length} retiro{pendingWithdrawals.length === 1 ? "" : "s"} pendiente{pendingWithdrawals.length === 1 ? "" : "s"}</strong>{" "}
              por {formatMoney(sum(pendingWithdrawals, (w) => Number(w.amount)))}. Pagar →
            </Link>
          ) : null}
        </section>
      ) : null}

      <Group title="Usuarios">
        <Metric label="Creadores" value={creators} />
        <Metric label="Marcas" value={brands} />
        <Metric label="Premium" value={premium} />
        <Metric label="Suspendidos" value={suspended} tone={suspended > 0 ? "warn" : undefined} />
      </Group>

      <Group title="Campañas y colaboraciones">
        <Metric label="Campañas abiertas" value={openCampaigns} />
        <Metric label="Campañas ocultas" value={hiddenCampaigns} />
        <Metric label="Colaboraciones en curso" value={activeCollabs} />
        <Metric label="Disputas abiertas" value={openDisputes ?? 0} tone={(openDisputes ?? 0) > 0 ? "warn" : undefined} />
      </Group>

      <Group title="Plata">
        <Metric label="Cargado en campañas (neto)" value={formatMoney(fundingTotal)} />
        <Metric label="Disponible en campañas" value={formatMoney(available)} />
        <Metric label="Retenido en escrow" value={formatMoney(held)} />
        <Metric label="Liberado (GMV)" value={formatMoney(gmv)} />
        <Metric label="Comisión Gaia (6%)" value={formatMoney(commission)} tone="good" />
        <Metric label="Ingresos Premium" value={formatMoney(premiumRevenue)} tone="good" />
      </Group>

      <Group title="Mails (últimos 7 días)">
        <Metric label="Enviados" value={emailsSent} />
        <Metric label="Con error" value={emailsFailed} tone={emailsFailed > 0 ? "warn" : undefined} />
      </Group>
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-sm font-bold uppercase tracking-wider text-taupe">{title}</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{children}</div>
    </section>
  );
}

function Metric({
  label,
  value,
  tone,
}: {
  label: string;
  value: string | number;
  tone?: "good" | "warn";
}) {
  return (
    <div className="rounded-2xl border border-bone bg-white p-4 shadow-sm">
      <p className="text-xs font-semibold text-taupe">{label}</p>
      <p
        className={
          tone === "warn"
            ? "mt-1 text-2xl font-bold text-amber-700"
            : tone === "good"
              ? "mt-1 text-2xl font-bold text-brand"
              : "mt-1 text-2xl font-bold text-ink"
        }
      >
        {value}
      </p>
    </div>
  );
}
