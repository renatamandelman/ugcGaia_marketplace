import Link from "next/link";
import { flashFrom, requireAdmin } from "@/lib/admin";
import { AdminFlash } from "@/components/admin/flash";
import { cn } from "@/components/ui/utils";
import {
  formatSupportDate,
  supportCategoryLabel,
  supportStatusLabel,
  supportStatusTone,
} from "@/lib/support";
import type { SupportStatus, SupportTicketRow } from "@/lib/db-types";

const filters: { value: SupportStatus | "all"; label: string }[] = [
  { value: "open", label: "Esperando respuesta" },
  { value: "answered", label: "Respondidos" },
  { value: "closed", label: "Cerrados" },
  { value: "all", label: "Todos" },
];

export default async function AdminSupportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const { admin } = await requireAdmin();

  const status = filters.some((f) => f.value === params.status)
    ? (params.status as SupportStatus | "all")
    : "open";

  let query = admin
    .from("support_tickets")
    .select("*, user:profiles(full_name, role, suspended_at)")
    .order("last_message_at", { ascending: status === "open" })
    .limit(100);
  if (status !== "all") query = query.eq("status", status);

  const { data } = await query;
  const tickets = (data ?? []) as (SupportTicketRow & {
    user: { full_name: string | null; role: string; suspended_at: string | null } | null;
  })[];

  return (
    <div>
      <AdminFlash {...flashFrom(params)} />

      <div className="mb-4 flex flex-wrap gap-1.5">
        {filters.map((filter) => (
          <Link
            key={filter.value}
            href={`/admin/support?status=${filter.value}`}
            className={cn(
              "rounded-full px-3 py-1.5 text-xs font-semibold",
              status === filter.value
                ? "bg-brand text-white"
                : "bg-white text-taupe ring-1 ring-inset ring-bone hover:bg-paper-deep"
            )}
          >
            {filter.label}
          </Link>
        ))}
      </div>

      {tickets.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-bone bg-white p-8 text-center text-sm text-taupe">
          No hay pedidos en esta lista.
        </p>
      ) : (
        <ul className="divide-y divide-bone/60 overflow-hidden rounded-2xl border border-bone bg-white">
          {tickets.map((ticket) => (
            <li key={ticket.id}>
              <Link
                href={`/admin/support/${ticket.id}`}
                className="flex items-center justify-between gap-3 px-5 py-4 transition-colors hover:bg-paper/60"
              >
                <div className="min-w-0">
                  <p className="flex items-center gap-2 truncate text-sm font-semibold text-ink">
                    {ticket.admin_unread ? (
                      <span className="size-2 shrink-0 rounded-full bg-amber-500" aria-label="Sin leer" />
                    ) : null}
                    {ticket.subject}
                  </p>
                  <p className="text-xs text-taupe">
                    {ticket.user?.full_name || "Usuario"} (
                    {ticket.user?.role === "brand" ? "marca" : ticket.user?.role === "admin" ? "admin" : "creador"}
                    {ticket.user?.suspended_at ? ", suspendido" : ""}) ·{" "}
                    {supportCategoryLabel[ticket.category]} · {formatSupportDate(ticket.last_message_at)}
                  </p>
                </div>
                <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold", supportStatusTone[ticket.status])}>
                  {supportStatusLabel[ticket.status]}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
