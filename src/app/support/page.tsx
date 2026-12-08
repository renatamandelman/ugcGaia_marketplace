import { BackLink } from "@/components/navigation/back-link";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { NewTicketForm } from "@/components/support/support-forms";
import { LifeBuoyIcon } from "@/components/ui/icons";
import { cn } from "@/components/ui/utils";
import {
  formatSupportDate,
  isSupportCategory,
  supportCategoryLabel,
  supportStatusLabel,
  supportStatusTone,
} from "@/lib/support";
import type { SupportCategory, SupportTicketRow } from "@/lib/db-types";

export const metadata: Metadata = { title: "Soporte" };

export default async function SupportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const collaborationId = typeof params.collaboration === "string" ? params.collaboration : null;
  const campaignId = typeof params.campaign === "string" ? params.campaign : null;

  // Contexto opcional: desde qué colaboración o campaña se pidió ayuda.
  let contextLabel: string | null = null;
  let defaultCategory: SupportCategory = isSupportCategory(params.category)
    ? params.category
    : "general";

  if (collaborationId) {
    const { data } = await supabase
      .from("collaborations")
      .select("brief_snapshot")
      .eq("id", collaborationId)
      .maybeSingle();
    const title = (data?.brief_snapshot as { title?: string } | null)?.title;
    if (data) {
      contextLabel = `la colaboración "${title ?? "sin título"}"`;
      if (!isSupportCategory(params.category)) defaultCategory = "collaboration";
    }
  } else if (campaignId) {
    const { data } = await supabase
      .from("campaigns")
      .select("title")
      .eq("id", campaignId)
      .maybeSingle();
    if (data) {
      contextLabel = `la campaña "${data.title}"`;
      if (!isSupportCategory(params.category)) defaultCategory = "campaign";
    }
  }

  const { data: ticketRows } = await supabase
    .from("support_tickets")
    .select("*")
    .eq("user_id", user.id)
    .order("last_message_at", { ascending: false });
  const tickets = (ticketRows ?? []) as SupportTicketRow[];

  return (
    <main className="mx-auto w-full max-w-5xl px-5 py-10 sm:px-8 sm:py-14">
      <BackLink href="/dashboard" label="Volver al inicio" />
      <div className="mt-4 flex items-center gap-3">
        <span className="flex size-11 items-center justify-center rounded-2xl bg-mint/40 text-brand">
          <LifeBuoyIcon width={22} height={22} />
        </span>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Soporte</h1>
          <p className="text-sm text-taupe">
            Escribile al equipo de Gaia: pagos, colaboraciones, tu cuenta o lo que necesites.
          </p>
        </div>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_400px]">
        <section className="order-2 lg:order-1">
          <h2 className="text-sm font-bold uppercase tracking-wider text-taupe">Tus pedidos</h2>
          {tickets.length === 0 ? (
            <p className="mt-3 rounded-2xl border border-dashed border-bone bg-white p-6 text-sm text-taupe">
              Todavía no escribiste a soporte.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-bone/60 overflow-hidden rounded-2xl border border-bone bg-white">
              {tickets.map((ticket) => (
                <li key={ticket.id}>
                  <Link
                    href={`/support/${ticket.id}`}
                    className="flex items-center justify-between gap-3 px-5 py-4 transition-colors hover:bg-paper/60"
                  >
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 truncate text-sm font-semibold text-ink">
                        {ticket.user_unread ? (
                          <span className="size-2 shrink-0 rounded-full bg-mint" aria-label="Respuesta nueva" />
                        ) : null}
                        {ticket.subject}
                      </p>
                      <p className="text-xs text-taupe">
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
        </section>

        <section className="order-1 rounded-3xl border border-bone bg-white p-6 shadow-sm lg:order-2">
          <h2 className="text-lg font-bold text-ink">Nuevo pedido</h2>
          <p className="mt-1 mb-5 text-xs text-taupe">
            Te respondemos acá y te avisamos por notificación.
          </p>
          <NewTicketForm
            defaultCategory={defaultCategory}
            collaborationId={contextLabel ? collaborationId : null}
            campaignId={contextLabel && !collaborationId ? campaignId : null}
            contextLabel={contextLabel}
          />
        </section>
      </div>
    </main>
  );
}
