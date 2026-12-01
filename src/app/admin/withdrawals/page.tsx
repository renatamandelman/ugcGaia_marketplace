import { flashFrom, requireAdmin } from "@/lib/admin";
import { markWithdrawalPaid } from "@/app/admin/actions";
import { AdminFlash } from "@/components/admin/flash";
import { formatMoney } from "@/lib/format";
import { cn } from "@/components/ui/utils";
import type { WithdrawalStatus } from "@/lib/db-types";

const statusLabel: Record<WithdrawalStatus, string> = {
  pending: "Pendiente",
  paid: "Pagado",
  cancelled: "Cancelado",
};

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default async function AdminWithdrawalsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const { admin } = await requireAdmin();

  const { data: rows } = await admin
    .from("withdrawals")
    .select("id, amount, method, destination, status, created_at, settled_at, creator:profiles(id, full_name)")
    .order("status", { ascending: false })
    .order("created_at", { ascending: true })
    .limit(100);

  const withdrawals = (rows ?? []).sort((a, b) =>
    a.status === b.status ? 0 : a.status === "pending" ? -1 : b.status === "pending" ? 1 : 0
  );

  return (
    <div>
      <AdminFlash {...flashFrom(params)} />

      <p className="mb-4 rounded-2xl bg-paper-deep p-4 text-xs leading-5 text-taupe">
        Los retiros todavía se pagan a mano: transferí el monto al CBU/alias del
        creador desde la cuenta de Gaia y después marcalo como pagado. Al
        marcarlo, el creador recibe el aviso de cobro por notificación y mail.
      </p>

      {withdrawals.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-bone bg-white p-8 text-center text-sm text-taupe">
          No hay retiros.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-bone bg-white">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-paper text-left text-xs uppercase tracking-wide text-taupe">
              <tr>
                <th className="px-4 py-3 font-semibold">Creador</th>
                <th className="px-4 py-3 font-semibold">Destino</th>
                <th className="px-4 py-3 text-right font-semibold">Monto</th>
                <th className="px-4 py-3 font-semibold">Pedido</th>
                <th className="px-4 py-3 font-semibold">Estado</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-bone/60">
              {withdrawals.map((row) => {
                const creator = Array.isArray(row.creator) ? row.creator[0] : row.creator;
                const status = row.status as WithdrawalStatus;
                return (
                  <tr key={row.id}>
                    <td className="px-4 py-3 font-semibold text-ink">{creator?.full_name ?? "—"}</td>
                    <td className="px-4 py-3">
                      <span className="text-xs text-taupe">{row.method === "cbu" ? "CBU/CVU" : "Alias"}</span>
                      <p className="font-mono text-xs text-ink">{row.destination}</p>
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-ink">
                      {formatMoney(Number(row.amount))}
                    </td>
                    <td className="px-4 py-3 text-xs text-taupe">{formatDateTime(row.created_at)}</td>
                    <td className="px-4 py-3">
                      <span
                        className={cn(
                          "rounded-full px-2.5 py-1 text-[11px] font-bold",
                          status === "pending"
                            ? "bg-gold/25 text-ink"
                            : status === "paid"
                              ? "bg-brand/10 text-brand"
                              : "bg-paper-deep text-taupe"
                        )}
                      >
                        {statusLabel[status]}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {status === "pending" ? (
                        <form action={markWithdrawalPaid}>
                          <input type="hidden" name="withdrawalId" value={row.id} />
                          <button
                            type="submit"
                            className="whitespace-nowrap rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-hover"
                          >
                            Marcar pagado
                          </button>
                        </form>
                      ) : row.settled_at ? (
                        <span className="text-xs text-taupe">{formatDateTime(row.settled_at)}</span>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
