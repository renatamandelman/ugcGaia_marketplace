import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { SupportThread } from "@/components/support/support-thread";
import { TicketReplyForm } from "@/components/support/support-forms";
import { ArrowLeftIcon } from "@/components/ui/icons";
import { cn } from "@/components/ui/utils";
import {
  supportCategoryLabel,
  supportStatusLabel,
  supportStatusTone,
} from "@/lib/support";
import type { SupportMessageRow, SupportTicketRow } from "@/lib/db-types";

export const metadata: Metadata = { title: "Pedido de soporte" };

export default async function SupportTicketPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: ticket }, { data: messageRows }, { data: profile }] = await Promise.all([
    supabase.from("support_tickets").select("*").eq("id", id).maybeSingle(),
    supabase
      .from("support_messages")
      .select("*")
      .eq("ticket_id", id)
      .order("created_at", { ascending: true }),
    supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
  ]);

  // RLS: si no es tuyo, no lo ves.
  if (!ticket) notFound();
  const row = ticket as SupportTicketRow;

  if (row.user_unread) {
    await supabase.rpc("mark_support_ticket_read", { p_ticket_id: id });
  }

  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-10 sm:px-8 sm:py-14">
      <Link
        href="/support"
        className="inline-flex items-center gap-2 text-sm font-medium text-brand hover:text-brand-deep"
      >
        <ArrowLeftIcon width={16} height={16} />
        Mis pedidos
      </Link>

      <header className="mt-4 border-b border-bone pb-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn("rounded-full px-2.5 py-1 text-[11px] font-bold", supportStatusTone[row.status])}>
            {supportStatusLabel[row.status]}
          </span>
          <span className="text-xs text-taupe">{supportCategoryLabel[row.category]}</span>
        </div>
        <h1 className="mt-2 text-xl font-semibold tracking-tight text-ink">{row.subject}</h1>
        {row.collaboration_id ? (
          <Link href={`/collaborations/${row.collaboration_id}`} className="text-xs font-semibold text-brand hover:text-brand-deep">
            Ver la colaboración →
          </Link>
        ) : row.campaign_id ? (
          <Link href={`/campaigns/${row.campaign_id}`} className="text-xs font-semibold text-brand hover:text-brand-deep">
            Ver la campaña →
          </Link>
        ) : null}
      </header>

      <div className="mt-6">
        <SupportThread
          messages={(messageRows ?? []) as SupportMessageRow[]}
          viewer="user"
          userName={profile?.full_name || "Vos"}
        />
      </div>

      <div className="mt-6 rounded-2xl border border-bone bg-paper/50 p-4">
        <TicketReplyForm ticketId={row.id} closed={row.status === "closed"} />
      </div>
    </main>
  );
}
