import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { cn } from "@/components/ui/utils";
import { daysUntilDeadline, formatDeadlineDate, formatMoney } from "@/lib/format";

const statusLabel: Record<string, string> = {
  brief_sent: "Brief enviado",
  in_progress: "En curso",
  submitted: "Entrega en revisión",
  approved: "Terminada",
  cancelled: "Cancelada",
};

const paymentLabel: Record<string, string> = {
  held: "Retenido",
  released: "Liberado",
  refunded: "Devuelto",
};

/** Días que se tolera sin respuesta antes de marcar alerta. */
const REVIEW_ALERT_DAYS = 3;
const NO_DELIVERY_ALERT_DAYS = 7;

function daysSince(iso: string, now: number): number {
  return Math.floor((now - new Date(iso).getTime()) / (24 * 3600 * 1000));
}

/** Fuera del componente: Date.now no es puro. */
function nowMs(): number {
  return Date.now();
}

export default async function AdminCollaborationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const { admin } = await requireAdmin();
  const view = params.view === "active" || params.view === "all" ? params.view : "alerts";
  const now = nowMs();

  const [{ data: rows }, { data: deliverables }, { data: disputes }] = await Promise.all([
    admin
      .from("collaborations")
      .select(
        "id, status, payment_status, amount, deadline, created_at, updated_at, campaign_id, brief_snapshot, brand:profiles!collaborations_brand_id_fkey(id, full_name), creator:profiles!collaborations_creator_id_fkey(id, full_name)"
      )
      .order("updated_at", { ascending: false })
      .limit(300),
    admin
      .from("deliverables")
      .select("collaboration_id, status, submitted_at, version")
      .order("version", { ascending: false }),
    admin.from("disputes").select("collaboration_id").eq("status", "open"),
  ]);

  const latest = new Map<string, { status: string; submitted_at: string }>();
  for (const d of deliverables ?? []) {
    if (!latest.has(d.collaboration_id)) latest.set(d.collaboration_id, d);
  }
  const disputed = new Set((disputes ?? []).map((d) => d.collaboration_id as string));
  const one = <T,>(value: T | T[] | null) => (Array.isArray(value) ? value[0] : value) ?? null;

  const items = (rows ?? []).map((row) => {
    const closed = row.status === "approved" || row.status === "cancelled";
    const delivery = latest.get(row.id);
    const alerts: string[] = [];

    if (!closed) {
      if (disputed.has(row.id)) alerts.push("Disputa abierta");
      if (row.deadline && daysUntilDeadline(row.deadline) < 0) {
        alerts.push(`Plazo vencido hace ${-daysUntilDeadline(row.deadline)} d`);
      }
      if (
        row.status === "submitted" &&
        delivery?.status === "submitted" &&
        daysSince(delivery.submitted_at, now) >= REVIEW_ALERT_DAYS
      ) {
        alerts.push(`Entrega sin revisar hace ${daysSince(delivery.submitted_at, now)} d`);
      }
      if (!delivery && daysSince(row.created_at, now) >= NO_DELIVERY_ALERT_DAYS) {
        alerts.push(`Sin entregas hace ${daysSince(row.created_at, now)} d`);
      }
    }

    return {
      ...row,
      closed,
      alerts,
      title: (row.brief_snapshot as { title?: string } | null)?.title ?? "Sin título",
      brand: one(row.brand),
      creator: one(row.creator),
    };
  });

  const visible = items.filter((item) =>
    view === "all" ? true : view === "active" ? !item.closed : item.alerts.length > 0
  );
  const alertCount = items.filter((item) => item.alerts.length > 0).length;

  const tabs = [
    { value: "alerts", label: `Con alertas (${alertCount})` },
    { value: "active", label: "En curso" },
    { value: "all", label: "Todas" },
  ];

  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-1.5">
        {tabs.map((tab) => (
          <Link
            key={tab.value}
            href={`/admin/collaborations?view=${tab.value}`}
            className={cn(
              "rounded-full px-3 py-1.5 text-xs font-semibold",
              view === tab.value
                ? "bg-brand text-white"
                : "bg-white text-taupe ring-1 ring-inset ring-bone hover:bg-paper-deep"
            )}
          >
            {tab.label}
          </Link>
        ))}
      </div>

      <p className="mb-3 text-xs text-taupe">
        Alertas automáticas: plazo vencido, entrega sin revisar hace {REVIEW_ALERT_DAYS}+ días,
        sin ninguna entrega a los {NO_DELIVERY_ALERT_DAYS} días, o disputa abierta.
      </p>

      {visible.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-bone bg-white p-8 text-center text-sm text-taupe">
          {view === "alerts" ? "No hay colaboraciones trabadas. 🎉" : "No hay colaboraciones."}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-bone bg-white">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-paper text-left text-xs uppercase tracking-wide text-taupe">
              <tr>
                <th className="px-4 py-3 font-semibold">Colaboración</th>
                <th className="px-4 py-3 font-semibold">Estado</th>
                <th className="px-4 py-3 text-right font-semibold">Monto</th>
                <th className="px-4 py-3 font-semibold">Entrega</th>
                <th className="px-4 py-3 font-semibold">Alertas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-bone/60">
              {visible.map((item) => (
                <tr key={item.id} className="align-top">
                  <td className="px-4 py-3">
                    <Link
                      href={`/campaigns/${item.campaign_id}`}
                      target="_blank"
                      className="font-semibold text-ink hover:text-brand"
                    >
                      {item.title}
                    </Link>
                    <p className="text-xs text-taupe">
                      {item.brand?.full_name ?? "Marca"} ↔ {item.creator?.full_name ?? "Creador"}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <p className="font-semibold text-ink">{statusLabel[item.status] ?? item.status}</p>
                    <p className="text-taupe">Pago {paymentLabel[item.payment_status]?.toLowerCase()}</p>
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-ink">
                    {formatMoney(Number(item.amount))}
                  </td>
                  <td className="px-4 py-3 text-xs text-taupe">
                    {item.deadline ? formatDeadlineDate(item.deadline) : "Sin fecha"}
                  </td>
                  <td className="px-4 py-3">
                    {item.alerts.length === 0 ? (
                      <span className="text-xs text-taupe">—</span>
                    ) : (
                      <ul className="space-y-1">
                        {item.alerts.map((alert) => (
                          <li
                            key={alert}
                            className="inline-block rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800"
                          >
                            {alert}
                          </li>
                        ))}
                      </ul>
                    )}
                    {item.alerts.some((a) => a.startsWith("Disputa")) ? (
                      <Link href="/admin/disputes" className="mt-1 block text-xs font-semibold text-brand">
                        Resolver →
                      </Link>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
