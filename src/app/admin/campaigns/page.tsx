import Link from "next/link";
import { flashFrom, requireAdmin } from "@/lib/admin";
import { moderateCampaign } from "@/app/admin/actions";
import { AdminFlash } from "@/components/admin/flash";
import { StatusBadge } from "@/components/ui/badge";
import { formatDeadlineDate, formatMoney } from "@/lib/format";
import { sanitizeSearchTerm } from "@/lib/creators";
import type { CampaignStatus } from "@/lib/db-types";

export default async function AdminCampaignsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const { admin } = await requireAdmin();

  const q = typeof params.q === "string" ? params.q : "";
  const filter =
    params.filter === "hidden" || params.filter === "open" || params.filter === "funded"
      ? params.filter
      : "";

  let query = admin
    .from("campaigns")
    .select(
      "id, title, status, category, budget_min, created_at, hidden_at, moderation_note, brand:profiles(id, full_name, suspended_at)"
    )
    .order("created_at", { ascending: false })
    .limit(200);

  const term = sanitizeSearchTerm(q);
  if (term) query = query.ilike("title", `%${term}%`);
  if (filter === "hidden") query = query.not("hidden_at", "is", null);
  if (filter === "open") query = query.eq("status", "open").is("hidden_at", null);

  const [{ data: campaigns }, { data: accounts }, { data: collaborations }] = await Promise.all([
    query,
    admin.from("campaign_accounts").select("campaign_id, available, held, released"),
    admin.from("collaborations").select("campaign_id, status"),
  ]);

  const accountById = new Map((accounts ?? []).map((a) => [a.campaign_id as string, a]));
  const activeByCampaign = new Map<string, number>();
  for (const c of collaborations ?? []) {
    if (c.status === "approved" || c.status === "cancelled") continue;
    activeByCampaign.set(c.campaign_id, (activeByCampaign.get(c.campaign_id) ?? 0) + 1);
  }

  let rows = (campaigns ?? []).map((campaign) => {
    const brand = Array.isArray(campaign.brand) ? campaign.brand[0] : campaign.brand;
    const account = accountById.get(campaign.id);
    return {
      ...campaign,
      brand,
      available: Number(account?.available ?? 0),
      held: Number(account?.held ?? 0),
      released: Number(account?.released ?? 0),
      active: activeByCampaign.get(campaign.id) ?? 0,
    };
  });
  if (filter === "funded") rows = rows.filter((row) => row.available + row.held > 0);

  const returnTo = `/admin/campaigns?${new URLSearchParams(
    Object.entries({ q, filter }).filter(([, v]) => v)
  ).toString()}`;

  return (
    <div>
      <AdminFlash {...flashFrom(params)} />

      <form className="flex flex-wrap items-end gap-3 rounded-2xl border border-bone bg-white p-4">
        <label className="flex min-w-[220px] flex-1 flex-col gap-1">
          <span className="text-xs font-semibold text-taupe">Buscar</span>
          <input name="q" defaultValue={q} placeholder="Título" className="input-field" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-taupe">Mostrar</span>
          <select name="filter" defaultValue={filter} className="input-field">
            <option value="">Todas</option>
            <option value="open">Abiertas y visibles</option>
            <option value="hidden">Ocultas por moderación</option>
            <option value="funded">Con saldo</option>
          </select>
        </label>
        <button
          type="submit"
          className="h-11 rounded-xl bg-brand px-5 text-sm font-semibold text-white hover:bg-brand-hover"
        >
          Filtrar
        </button>
      </form>

      <p className="mt-4 text-sm text-taupe">{rows.length} campañas</p>

      <ul className="mt-2 space-y-3">
        {rows.map((row) => (
          <li key={row.id} className="rounded-2xl border border-bone bg-white p-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={row.status as CampaignStatus} />
                  {row.hidden_at ? (
                    <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700">
                      Oculta
                    </span>
                  ) : null}
                  {row.brand?.suspended_at ? (
                    <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700">
                      Marca suspendida
                    </span>
                  ) : null}
                </div>
                <Link
                  href={`/campaigns/${row.id}`}
                  target="_blank"
                  className="mt-1 block text-base font-semibold text-ink hover:text-brand"
                >
                  {row.title} ↗
                </Link>
                <p className="text-xs text-taupe">
                  {row.brand?.full_name ?? "Marca"} · {row.category} · creada{" "}
                  {formatDeadlineDate(String(row.created_at).slice(0, 10))} ·{" "}
                  {row.active} colaboración{row.active === 1 ? "" : "es"} en curso
                </p>
                <p className="mt-1 text-xs text-ink">
                  Disponible <strong>{formatMoney(row.available)}</strong> · Retenido{" "}
                  <strong>{formatMoney(row.held)}</strong> · Liberado{" "}
                  {formatMoney(row.released)}
                </p>
                {row.hidden_at && row.moderation_note ? (
                  <p className="mt-1 text-xs text-red-700">Motivo: {row.moderation_note}</p>
                ) : null}
              </div>

              <div className="flex flex-col gap-2 lg:w-80">
                {row.hidden_at ? (
                  <form action={moderateCampaign}>
                    <input type="hidden" name="campaignId" value={row.id} />
                    <input type="hidden" name="action" value="unhide" />
                    <input type="hidden" name="returnTo" value={returnTo} />
                    <button
                      type="submit"
                      className="w-full rounded-lg bg-brand/10 px-3 py-2 text-xs font-semibold text-brand hover:bg-brand/20"
                    >
                      Volver a mostrar
                    </button>
                  </form>
                ) : (
                  <form action={moderateCampaign} className="flex gap-2">
                    <input type="hidden" name="campaignId" value={row.id} />
                    <input type="hidden" name="action" value="hide" />
                    <input type="hidden" name="returnTo" value={returnTo} />
                    <input
                      name="note"
                      required
                      minLength={5}
                      placeholder="Motivo para ocultarla"
                      className="h-9 min-w-0 flex-1 rounded-lg border border-bone px-3 text-xs outline-none focus:border-brand"
                    />
                    <button
                      type="submit"
                      className="shrink-0 rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
                    >
                      Ocultar
                    </button>
                  </form>
                )}
                {row.status === "open" ? (
                  <form action={moderateCampaign}>
                    <input type="hidden" name="campaignId" value={row.id} />
                    <input type="hidden" name="action" value="close" />
                    <input type="hidden" name="returnTo" value={returnTo} />
                    <button
                      type="submit"
                      className="w-full rounded-lg bg-paper-deep px-3 py-2 text-xs font-semibold text-ink hover:bg-bone"
                    >
                      Cerrar postulaciones
                    </button>
                  </form>
                ) : null}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
