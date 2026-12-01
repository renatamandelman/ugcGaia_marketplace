import { flashFrom, requireAdmin } from "@/lib/admin";
import { retryEmail, sendPendingEmailsNow } from "@/app/admin/actions";
import { AdminFlash } from "@/components/admin/flash";
import { isEmailConfigured } from "@/lib/email/dispatch";
import { cn } from "@/components/ui/utils";
import type { EmailStatus } from "@/lib/db-types";

const statusLabel: Record<EmailStatus, string> = {
  pending: "En cola",
  sending: "Enviando",
  sent: "Enviado",
  skipped: "Omitido",
  failed: "Error",
};

const statusTone: Record<EmailStatus, string> = {
  pending: "bg-gold/25 text-ink",
  sending: "bg-sky-50 text-sky-700",
  sent: "bg-brand/10 text-brand",
  skipped: "bg-paper-deep text-taupe",
  failed: "bg-red-50 text-red-700",
};

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default async function AdminEmailsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const { admin } = await requireAdmin();

  const filter =
    typeof params.status === "string" && params.status in statusLabel
      ? (params.status as EmailStatus)
      : null;

  let query = admin
    .from("notifications")
    .select("id, type, title, email_status, email_error, email_attempts, emailed_at, created_at, user:profiles(full_name)")
    .neq("type", "message_received")
    .order("created_at", { ascending: false })
    .limit(100);
  if (filter) query = query.eq("email_status", filter);

  const { data: rows } = await query;
  const configured = isEmailConfigured();

  return (
    <div>
      <AdminFlash {...flashFrom(params)} />

      {!configured ? (
        <div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <strong>Los mails no se están mandando:</strong> falta{" "}
          <code className="rounded bg-white/70 px-1">RESEND_API_KEY</code> en las
          variables de entorno. Las notificaciones quedan en cola 48 h y se
          mandan cuando la configures.
        </div>
      ) : null}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {[null, "failed", "pending", "sent", "skipped"].map((value) => (
            <a
              key={value ?? "all"}
              href={value ? `/admin/emails?status=${value}` : "/admin/emails"}
              className={cn(
                "rounded-full px-3 py-1.5 text-xs font-semibold",
                filter === value
                  ? "bg-brand text-white"
                  : "bg-white text-taupe ring-1 ring-inset ring-bone hover:bg-paper-deep"
              )}
            >
              {value ? statusLabel[value as EmailStatus] : "Todos"}
            </a>
          ))}
        </div>
        {configured ? (
          <form action={sendPendingEmailsNow}>
            <button
              type="submit"
              className="rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-hover"
            >
              Enviar pendientes ahora
            </button>
          </form>
        ) : null}
      </div>

      <ul className="divide-y divide-bone/60 overflow-hidden rounded-2xl border border-bone bg-white">
        {(rows ?? []).map((row) => {
          const status = (row.email_status ?? "skipped") as EmailStatus;
          const user = Array.isArray(row.user) ? row.user[0] : row.user;
          return (
            <li key={row.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-ink">{row.title}</p>
                <p className="text-xs text-taupe">
                  Para {user?.full_name ?? "usuario"} · {row.type} · {formatDateTime(row.created_at)}
                  {row.email_attempts ? ` · ${row.email_attempts} intento${row.email_attempts === 1 ? "" : "s"}` : ""}
                </p>
                {row.email_error && status !== "sent" ? (
                  <p className="mt-0.5 truncate text-xs text-red-700">{row.email_error}</p>
                ) : null}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className={cn("rounded-full px-2.5 py-1 text-[11px] font-bold", statusTone[status])}>
                  {statusLabel[status]}
                </span>
                {status === "failed" && configured ? (
                  <form action={retryEmail}>
                    <input type="hidden" name="notificationId" value={row.id} />
                    <button
                      type="submit"
                      className="rounded-lg px-2.5 py-1 text-xs font-semibold text-brand hover:bg-brand/10"
                    >
                      Reintentar
                    </button>
                  </form>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
