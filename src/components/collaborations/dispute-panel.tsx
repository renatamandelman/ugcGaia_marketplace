"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { openDispute, respondDispute } from "@/app/collaborations/actions";
import { disputeOutcome, resolutionLabel } from "@/lib/disputes";
import { formatDeadlineDate } from "@/lib/format";
import type { DisputeRow } from "@/lib/db-types";

/**
 * Disputas de una colaboración: muestra la abierta (pago congelado), las
 * resueltas con la nota del admin, y el formulario para abrir una nueva.
 */
export function DisputePanel({
  collaborationId,
  disputes,
  canOpen,
  viewerId,
}: {
  collaborationId: string;
  disputes: DisputeRow[];
  canOpen: boolean;
  viewerId: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const active = disputes.find((dispute) => dispute.status === "open");
  const resolved = disputes.filter((dispute) => dispute.status === "resolved");

  const canRespond = Boolean(active && !active.response && active.opened_by !== viewerId);

  const sendResponse = () => {
    if (!active) return;
    setError(null);
    startTransition(async () => {
      const result = await respondDispute(collaborationId, active.id, reason);
      if (result.error) {
        setError(result.error);
        return;
      }
      setReason("");
      router.refresh();
    });
  };

  const submit = () => {
    setError(null);
    startTransition(async () => {
      const result = await openDispute(collaborationId, reason);
      if (result.error) {
        setError(result.error);
        return;
      }
      setOpen(false);
      setReason("");
      router.refresh();
    });
  };

  if (!active && resolved.length === 0 && !canOpen) return null;

  return (
    <section className="rounded-2xl border border-bone bg-white p-5 shadow-sm">
      <h2 className="text-sm font-semibold text-ink">Disputas</h2>

      {active ? (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm">
          <p className="font-semibold text-amber-900">
            Disputa abierta · pago congelado
          </p>
          <p className="mt-1 text-xs text-amber-800">
            {active.opened_by === viewerId ? "La abriste vos" : "La abrió la otra parte"} el{" "}
            {formatDeadlineDate(active.created_at.slice(0, 10))}. El equipo de Gaia lee las
            dos versiones y decide: pago completo, devolución, dividirlo o seguir trabajando.
          </p>
          <p className="mt-2 whitespace-pre-line text-xs text-amber-900">
            <span className="font-semibold">Motivo:</span> {active.reason}
          </p>
          {active.response ? (
            <p className="mt-2 whitespace-pre-line text-xs text-amber-900">
              <span className="font-semibold">
                {active.opened_by === viewerId ? "Respuesta de la otra parte:" : "Tu respuesta:"}
              </span>{" "}
              {active.response}
            </p>
          ) : canRespond ? (
            <div className="mt-3 space-y-2">
              <label htmlFor="dispute-response" className="text-xs font-semibold text-amber-900">
                Contá tu versión (se envía una sola vez)
              </label>
              <textarea
                id="dispute-response"
                rows={4}
                maxLength={4000}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="Qué pasó desde tu lado. Podés pegar links como prueba."
                className="w-full resize-y rounded-xl border border-amber-200 bg-white px-3.5 py-2.5 text-sm text-ink outline-none focus:border-brand"
              />
              {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}
              <button
                type="button"
                onClick={sendResponse}
                disabled={pending}
                className="w-full rounded-xl bg-brand px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-hover disabled:opacity-60"
              >
                {pending ? "Enviando…" : "Enviar mi versión"}
              </button>
            </div>
          ) : (
            <p className="mt-2 text-xs text-amber-800">Esperando la respuesta de la otra parte.</p>
          )}
        </div>
      ) : null}

      {resolved.map((dispute) => (
        <div
          key={dispute.id}
          className="mt-3 rounded-xl border border-bone bg-paper p-3.5 text-sm"
        >
          <p className="font-semibold text-ink">
            Resuelta: {dispute.resolution ? resolutionLabel[dispute.resolution] : "—"}
          </p>
          <p className="mt-1 text-xs text-ink">{disputeOutcome(dispute)}</p>
          {dispute.admin_note ? (
            <p className="mt-1 text-xs text-taupe">
              <span className="font-semibold">Nota del equipo:</span> {dispute.admin_note}
            </p>
          ) : null}
        </div>
      ))}

      {!active && canOpen ? (
        open ? (
          <div className="mt-3 space-y-2">
            <label htmlFor="dispute-reason" className="text-xs font-semibold text-taupe">
              ¿Qué pasó?
            </label>
            <textarea
              id="dispute-reason"
              rows={4}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Contanos el problema: entregas que no cumplen el brief, falta de respuesta, plazos vencidos…"
              className="w-full resize-y rounded-xl border border-bone bg-paper/50 px-3.5 py-2.5 text-sm text-ink outline-none focus:border-brand focus:bg-white"
            />
            {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={submit}
                disabled={pending}
                className="flex-1 rounded-xl bg-amber-600 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-amber-700 disabled:opacity-60"
              >
                {pending ? "Enviando…" : "Abrir disputa"}
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                disabled={pending}
                className="rounded-xl px-3 py-2 text-sm font-semibold text-taupe hover:text-ink"
              >
                Cancelar
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="mt-1 text-xs leading-5 text-taupe">
              Si no se ponen de acuerdo, el equipo de Gaia media. Mientras
              tanto el pago queda congelado.
            </p>
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="mt-3 inline-flex h-9 w-full items-center justify-center rounded-xl bg-paper-deep text-sm font-medium text-ink transition-colors hover:bg-bone"
            >
              Abrir una disputa
            </button>
          </>
        )
      ) : null}
    </section>
  );
}
