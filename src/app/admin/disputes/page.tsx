import Link from "next/link";
import { flashFrom, requireAdmin } from "@/lib/admin";
import { resolveDispute } from "@/app/admin/actions";
import { AdminFlash } from "@/components/admin/flash";
import { formatMoney } from "@/lib/format";
import type { DisputeRow } from "@/lib/db-types";

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

type Party = { id: string; full_name: string | null };
function one<T>(value: T | T[] | null): T | null {
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

export default async function AdminDisputesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const { admin } = await requireAdmin();

  const { data: disputeRows } = await admin
    .from("disputes")
    .select("*")
    .order("status", { ascending: true })
    .order("created_at", { ascending: false })
    .limit(50);

  const disputes = (disputeRows ?? []) as DisputeRow[];
  const collabIds = [...new Set(disputes.map((d) => d.collaboration_id))];

  const [{ data: collabs }, { data: deliverables }, { data: conversations }] =
    collabIds.length > 0
      ? await Promise.all([
          admin
            .from("collaborations")
            .select(
              "id, application_id, status, payment_status, amount, creator_amount, campaign:campaigns(id, title), brand:profiles!collaborations_brand_id_fkey(id, full_name), creator:profiles!collaborations_creator_id_fkey(id, full_name)"
            )
            .in("id", collabIds),
          admin
            .from("deliverables")
            .select("collaboration_id, version, status, external_url, file_path, notes, feedback, submitted_at")
            .in("collaboration_id", collabIds)
            .order("version", { ascending: false }),
          admin.from("conversations").select("id, application_id"),
        ])
      : [{ data: [] }, { data: [] }, { data: [] }];

  const collabById = new Map((collabs ?? []).map((c) => [c.id as string, c]));
  const latestDeliverable = new Map<string, NonNullable<typeof deliverables>[number]>();
  for (const d of deliverables ?? []) {
    if (!latestDeliverable.has(d.collaboration_id)) latestDeliverable.set(d.collaboration_id, d);
  }

  // Chat entre las partes: contexto clave para decidir.
  const conversationByApplication = new Map(
    (conversations ?? []).map((c) => [c.application_id as string, c.id as string])
  );
  const openDisputes = disputes.filter((d) => d.status === "open");
  const messagesByCollab = new Map<string, { sender_id: string; body: string; created_at: string }[]>();
  await Promise.all(
    openDisputes.map(async (dispute) => {
      const collab = collabById.get(dispute.collaboration_id);
      const conversationId = collab
        ? conversationByApplication.get(collab.application_id as string)
        : undefined;
      if (!conversationId) return;
      const { data } = await admin
        .from("messages")
        .select("sender_id, body, created_at")
        .eq("conversation_id", conversationId)
        .order("created_at", { ascending: false })
        .limit(8);
      messagesByCollab.set(dispute.collaboration_id, (data ?? []).reverse());
    })
  );

  // URLs firmadas para ver archivos privados de las entregas.
  const signed = new Map<string, string>();
  await Promise.all(
    [...latestDeliverable.values()]
      .filter((d) => d.file_path)
      .map(async (d) => {
        const { data } = await admin.storage
          .from("deliverables")
          .createSignedUrl(d.file_path as string, 3600);
        if (data?.signedUrl) signed.set(d.collaboration_id, data.signedUrl);
      })
  );

  return (
    <div>
      <AdminFlash {...flashFrom(params)} />

      {disputes.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-bone bg-white p-8 text-center text-sm text-taupe">
          No hay disputas. Cuando una marca o un creador abra una, aparece acá.
        </p>
      ) : null}

      <ul className="space-y-4">
        {disputes.map((dispute) => {
          const collab = collabById.get(dispute.collaboration_id);
          const campaign = one(collab?.campaign ?? null) as { id: string; title: string } | null;
          const brand = one(collab?.brand ?? null) as Party | null;
          const creator = one(collab?.creator ?? null) as Party | null;
          const nameOf = (id: string) =>
            id === brand?.id ? `${brand?.full_name ?? "Marca"} (marca)` : `${creator?.full_name ?? "Creador"} (creador)`;
          const deliverable = latestDeliverable.get(dispute.collaboration_id);
          const deliverableUrl = deliverable?.external_url || signed.get(dispute.collaboration_id);
          const messages = messagesByCollab.get(dispute.collaboration_id) ?? [];
          const open = dispute.status === "open";

          return (
            <li
              key={dispute.id}
              className={
                open
                  ? "rounded-2xl border border-amber-200 bg-white p-5 shadow-sm"
                  : "rounded-2xl border border-bone bg-white/70 p-5"
              }
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <span
                    className={
                      open
                        ? "rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800"
                        : "rounded-full bg-paper-deep px-2.5 py-0.5 text-[11px] font-bold text-taupe"
                    }
                  >
                    {open ? "Abierta" : dispute.resolution === "release" ? "Resuelta: pago liberado" : "Resuelta: pago devuelto"}
                  </span>
                  <h2 className="mt-2 text-base font-semibold text-ink">
                    {campaign?.title ?? "Colaboración"}
                  </h2>
                  <p className="text-xs text-taupe">
                    {brand?.full_name ?? "Marca"} ↔ {creator?.full_name ?? "Creador"} · abierta por{" "}
                    {nameOf(dispute.opened_by)} el {formatDateTime(dispute.created_at)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs uppercase tracking-wide text-taupe">En juego</p>
                  <p className="text-xl font-bold text-ink">{formatMoney(Number(collab?.amount ?? 0))}</p>
                  <p className="text-xs text-taupe">
                    {formatMoney(Number(collab?.creator_amount ?? 0))} neto creador
                  </p>
                </div>
              </div>

              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                <div className="space-y-3">
                  <div className="rounded-xl bg-paper p-3 text-sm">
                    <p className="text-xs font-semibold uppercase tracking-wide text-taupe">Motivo</p>
                    <p className="mt-1 whitespace-pre-line text-ink">{dispute.reason}</p>
                  </div>
                  <div className="rounded-xl bg-paper p-3 text-sm">
                    <p className="text-xs font-semibold uppercase tracking-wide text-taupe">
                      Última entrega
                    </p>
                    {deliverable ? (
                      <>
                        <p className="mt-1 text-ink">
                          Versión {deliverable.version} · {deliverable.status} ·{" "}
                          {formatDateTime(deliverable.submitted_at)}
                        </p>
                        {deliverable.notes ? (
                          <p className="mt-1 text-xs text-taupe">Notas: {deliverable.notes}</p>
                        ) : null}
                        {deliverable.feedback ? (
                          <p className="mt-1 text-xs text-taupe">Feedback de la marca: {deliverable.feedback}</p>
                        ) : null}
                        {deliverableUrl ? (
                          <a
                            href={deliverableUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-1 inline-block text-xs font-semibold text-brand hover:text-brand-deep"
                          >
                            Abrir entrega ↗
                          </a>
                        ) : null}
                      </>
                    ) : (
                      <p className="mt-1 text-taupe">El creador no subió entregas.</p>
                    )}
                  </div>
                  {campaign ? (
                    <Link
                      href={`/campaigns/${campaign.id}`}
                      target="_blank"
                      className="inline-block text-xs font-semibold text-brand hover:text-brand-deep"
                    >
                      Ver brief ↗
                    </Link>
                  ) : null}
                </div>

                {open ? (
                  <div className="rounded-xl bg-paper p-3 text-sm">
                    <p className="text-xs font-semibold uppercase tracking-wide text-taupe">
                      Últimos mensajes del chat
                    </p>
                    {messages.length === 0 ? (
                      <p className="mt-1 text-taupe">Sin mensajes.</p>
                    ) : (
                      <ul className="mt-2 max-h-64 space-y-2 overflow-y-auto">
                        {messages.map((message, index) => (
                          <li key={index} className="text-xs">
                            <span className="font-semibold text-ink">{nameOf(message.sender_id)}:</span>{" "}
                            <span className="text-taupe">{message.body}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl bg-paper p-3 text-sm">
                    <p className="text-xs font-semibold uppercase tracking-wide text-taupe">Resolución</p>
                    <p className="mt-1 text-ink">{dispute.admin_note}</p>
                    {dispute.resolved_at ? (
                      <p className="mt-1 text-xs text-taupe">{formatDateTime(dispute.resolved_at)}</p>
                    ) : null}
                  </div>
                )}
              </div>

              {open ? (
                <form action={resolveDispute} className="mt-4 space-y-2 border-t border-bone pt-4">
                  <input type="hidden" name="disputeId" value={dispute.id} />
                  <label className="block text-xs font-semibold text-taupe" htmlFor={`note-${dispute.id}`}>
                    Nota para las dos partes (se les manda por notificación y mail)
                  </label>
                  <textarea
                    id={`note-${dispute.id}`}
                    name="note"
                    required
                    minLength={5}
                    rows={2}
                    className="w-full rounded-xl border border-bone px-3.5 py-2.5 text-sm outline-none focus:border-brand"
                    placeholder="Ej: la entrega cumple el brief; se libera el pago."
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="submit"
                      name="resolution"
                      value="release"
                      className="rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-hover"
                    >
                      Liberar pago al creador
                    </button>
                    <button
                      type="submit"
                      name="resolution"
                      value="refund"
                      className="rounded-xl bg-paper-deep px-4 py-2 text-sm font-semibold text-ink hover:bg-bone"
                    >
                      Devolver a la campaña
                    </button>
                  </div>
                </form>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
