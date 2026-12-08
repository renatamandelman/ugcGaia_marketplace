import Link from "next/link";
import { notFound } from "next/navigation";
import { flashFrom, requireAdmin } from "@/lib/admin";
import { adminReplySupport, setSupportStatus } from "@/app/admin/actions";
import { AdminFlash } from "@/components/admin/flash";
import { SupportThread } from "@/components/support/support-thread";
import { ArrowLeftIcon } from "@/components/ui/icons";
import { cn } from "@/components/ui/utils";
import { formatMoney } from "@/lib/format";
import { toAccount } from "@/lib/campaign-account";
import {
  supportCategoryLabel,
  supportStatusLabel,
  supportStatusTone,
} from "@/lib/support";
import type { SupportMessageRow, SupportTicketRow } from "@/lib/db-types";

const collabStatusLabel: Record<string, string> = {
  brief_sent: "Brief enviado",
  in_progress: "En curso",
  submitted: "Entrega en revisión",
  approved: "Terminada",
  cancelled: "Cancelada",
};

const paymentLabel: Record<string, string> = {
  held: "retenido",
  released: "liberado",
  refunded: "devuelto",
};

export default async function AdminSupportTicketPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const { admin } = await requireAdmin();

  const [{ data: ticketRow }, { data: messageRows }] = await Promise.all([
    admin.from("support_tickets").select("*").eq("id", id).maybeSingle(),
    admin.from("support_messages").select("*").eq("ticket_id", id).order("created_at"),
  ]);

  if (!ticketRow) notFound();
  const ticket = ticketRow as SupportTicketRow;

  if (ticket.admin_unread) {
    await admin.rpc("admin_mark_support_read", { p_ticket_id: id });
  }

  // Contexto para responder sin salir de la pantalla.
  const [{ data: profile }, { data: authUser }, { data: collab }, { data: campaign }, { data: otherTickets }] =
    await Promise.all([
      admin
        .from("profiles")
        .select("full_name, role, plan, suspended_at, suspension_reason, created_at")
        .eq("id", ticket.user_id)
        .maybeSingle(),
      admin.auth.admin.getUserById(ticket.user_id),
      ticket.collaboration_id
        ? admin
            .from("collaborations")
            .select(
              "id, status, payment_status, amount, campaign_id, brief_snapshot, brand:profiles!collaborations_brand_id_fkey(full_name), creator:profiles!collaborations_creator_id_fkey(full_name)"
            )
            .eq("id", ticket.collaboration_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      ticket.campaign_id
        ? admin
            .from("campaigns")
            .select("id, title, status, brand_id, hidden_at")
            .eq("id", ticket.campaign_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      admin
        .from("support_tickets")
        .select("id, subject, status")
        .eq("user_id", ticket.user_id)
        .neq("id", id)
        .order("created_at", { ascending: false })
        .limit(5),
    ]);

  const accountCampaignId = campaign?.id ?? collab?.campaign_id ?? null;
  const { data: accountRow } = accountCampaignId
    ? await admin.from("campaign_accounts").select("*").eq("campaign_id", accountCampaignId).maybeSingle()
    : { data: null };
  const { data: openDispute } = collab
    ? await admin
        .from("disputes")
        .select("id")
        .eq("collaboration_id", collab.id)
        .eq("status", "open")
        .maybeSingle()
    : { data: null };

  const userName = profile?.full_name || "Usuario";
  const one = <T,>(value: T | T[] | null | undefined) =>
    (Array.isArray(value) ? value[0] : value) ?? null;
  const collabTitle = (collab?.brief_snapshot as { title?: string } | null)?.title;

  return (
    <div>
      <Link
        href="/admin/support"
        className="inline-flex items-center gap-2 text-sm font-medium text-brand hover:text-brand-deep"
      >
        <ArrowLeftIcon width={16} height={16} />
        Todos los pedidos
      </Link>

      <div className="mt-4">
        <AdminFlash {...flashFrom(query)} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <section>
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn("rounded-full px-2.5 py-1 text-[11px] font-bold", supportStatusTone[ticket.status])}>
              {supportStatusLabel[ticket.status]}
            </span>
            <span className="text-xs text-taupe">{supportCategoryLabel[ticket.category]}</span>
          </div>
          <h2 className="mt-2 text-xl font-semibold tracking-tight text-ink">{ticket.subject}</h2>

          <div className="mt-5">
            <SupportThread
              messages={(messageRows ?? []) as SupportMessageRow[]}
              viewer="admin"
              userName={userName}
            />
          </div>

          <form action={adminReplySupport} className="mt-6 space-y-3 rounded-2xl border border-bone bg-white p-4">
            <input type="hidden" name="ticketId" value={ticket.id} />
            <textarea
              name="body"
              required
              maxLength={4000}
              rows={5}
              placeholder={`Respuesta para ${userName}…`}
              className="w-full resize-y rounded-xl border border-bone px-4 py-3 text-sm leading-6 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
            />
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="submit"
                name="close"
                value="1"
                className="rounded-xl bg-paper-deep px-4 py-2 text-sm font-semibold text-ink hover:bg-bone"
              >
                Responder y cerrar
              </button>
              <button
                type="submit"
                name="close"
                value="0"
                className="rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-hover"
              >
                Responder
              </button>
            </div>
          </form>

          <form action={setSupportStatus} className="mt-3 text-right">
            <input type="hidden" name="ticketId" value={ticket.id} />
            <input type="hidden" name="status" value={ticket.status === "closed" ? "open" : "closed"} />
            <button type="submit" className="text-xs font-semibold text-taupe underline-offset-2 hover:text-ink hover:underline">
              {ticket.status === "closed" ? "Reabrir sin responder" : "Cerrar sin responder"}
            </button>
          </form>
        </section>

        <aside className="space-y-4">
          <Card title="Usuario">
            <p className="font-semibold text-ink">{userName}</p>
            <p className="text-xs text-taupe">{authUser?.user?.email ?? "sin mail"}</p>
            <p className="mt-1 text-xs text-taupe">
              {profile?.role === "brand" ? "Marca" : profile?.role === "admin" ? "Admin" : "Creador"}
              {profile?.plan === "premium" ? " · Premium" : ""}
            </p>
            {profile?.suspended_at ? (
              <p className="mt-2 rounded-lg bg-red-50 px-2.5 py-1.5 text-xs text-red-700">
                Suspendido. Motivo: {profile.suspension_reason ?? "—"}
              </p>
            ) : null}
            <Link
              href={`/admin/users?q=${encodeURIComponent(userName)}`}
              className="mt-2 inline-block text-xs font-semibold text-brand hover:text-brand-deep"
            >
              Ver en Usuarios →
            </Link>
          </Card>

          {collab ? (
            <Card title="Colaboración">
              <p className="font-semibold text-ink">{collabTitle ?? "Sin título"}</p>
              <p className="text-xs text-taupe">
                {one(collab.brand)?.full_name ?? "Marca"} ↔ {one(collab.creator)?.full_name ?? "Creador"}
              </p>
              <p className="mt-1 text-xs text-ink">
                {collabStatusLabel[collab.status] ?? collab.status} · {formatMoney(Number(collab.amount))}{" "}
                {paymentLabel[collab.payment_status] ?? collab.payment_status}
              </p>
              {openDispute ? (
                <Link href="/admin/disputes" className="mt-2 inline-block text-xs font-semibold text-amber-700">
                  Tiene una disputa abierta →
                </Link>
              ) : null}
            </Card>
          ) : null}

          {campaign ? (
            <Card title="Campaña">
              <Link href={`/campaigns/${campaign.id}`} target="_blank" className="font-semibold text-ink hover:text-brand">
                {campaign.title} ↗
              </Link>
              <p className="text-xs text-taupe">
                {campaign.status}
                {campaign.hidden_at ? " · oculta por moderación" : ""}
              </p>
            </Card>
          ) : null}

          {accountRow ? (
            <Card title="Cuenta de la campaña">
              {(() => {
                const account = toAccount(accountRow, accountCampaignId as string, "");
                return (
                  <dl className="space-y-1 text-xs">
                    <Row label="Disponible" value={formatMoney(account.available)} />
                    <Row label="Retenido" value={formatMoney(account.held)} />
                    <Row label="Liberado" value={formatMoney(account.released)} />
                    <Row label="Reembolsado a tarjeta" value={formatMoney(account.refunded_out)} />
                  </dl>
                );
              })()}
            </Card>
          ) : null}

          {(otherTickets ?? []).length > 0 ? (
            <Card title="Otros pedidos de este usuario">
              <ul className="space-y-1">
                {(otherTickets ?? []).map((other) => (
                  <li key={other.id}>
                    <Link href={`/admin/support/${other.id}`} className="text-xs text-brand hover:text-brand-deep">
                      {other.subject}
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-bone bg-white p-4 text-sm">
      <p className="mb-2 text-xs font-bold uppercase tracking-wider text-taupe">{title}</p>
      {children}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-taupe">{label}</dt>
      <dd className="font-semibold text-ink">{value}</dd>
    </div>
  );
}
