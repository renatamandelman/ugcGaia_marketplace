"use client";

import { useActionState, useEffect, useRef } from "react";
import {
  openSupportTicket,
  replySupportTicket,
  type SupportFormState,
} from "@/app/support/actions";
import { buttonClasses } from "@/components/ui/button";
import { supportCategoryLabel } from "@/lib/support";
import type { SupportCategory } from "@/lib/db-types";

const fieldClasses =
  "w-full rounded-xl border border-bone bg-white px-4 text-sm text-ink outline-none transition-colors focus:border-brand focus:ring-2 focus:ring-brand/20";

function ErrorText({ state }: { state: SupportFormState }) {
  return state.error ? (
    <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700">
      {state.error}
    </p>
  ) : null;
}

/** Formulario para abrir un pedido de soporte (con contexto opcional). */
export function NewTicketForm({
  defaultCategory = "general",
  defaultSubject = "",
  collaborationId,
  campaignId,
  contextLabel,
}: {
  defaultCategory?: SupportCategory;
  defaultSubject?: string;
  collaborationId?: string | null;
  campaignId?: string | null;
  contextLabel?: string | null;
}) {
  const [state, formAction, pending] = useActionState(openSupportTicket, {});

  return (
    <form action={formAction} className="space-y-4">
      {collaborationId ? <input type="hidden" name="collaborationId" value={collaborationId} /> : null}
      {campaignId ? <input type="hidden" name="campaignId" value={campaignId} /> : null}

      {contextLabel ? (
        <p className="rounded-xl bg-paper-deep px-3.5 py-2.5 text-xs text-taupe">
          Sobre: <span className="font-semibold text-ink">{contextLabel}</span>. El
          equipo de Gaia va a ver los datos de esto junto con tu mensaje.
        </p>
      ) : null}

      <label className="block">
        <span className="text-sm font-medium text-ink">Tema</span>
        <select name="category" defaultValue={defaultCategory} className={`${fieldClasses} mt-1.5 h-11`}>
          {Object.entries(supportCategoryLabel).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>

      <label className="block">
        <span className="text-sm font-medium text-ink">Asunto</span>
        <input
          name="subject"
          required
          minLength={3}
          maxLength={120}
          defaultValue={defaultSubject}
          placeholder="En pocas palabras, ¿qué pasa?"
          className={`${fieldClasses} mt-1.5 h-11`}
        />
      </label>

      <label className="block">
        <span className="text-sm font-medium text-ink">Mensaje</span>
        <textarea
          name="body"
          required
          minLength={10}
          maxLength={4000}
          rows={6}
          placeholder="Contanos con detalle. Si es sobre un pago, sumá el monto y la fecha."
          className={`${fieldClasses} mt-1.5 resize-y py-3 leading-6`}
        />
      </label>

      <ErrorText state={state} />

      <button type="submit" disabled={pending} className={buttonClasses("primary", "lg", "w-full")}>
        {pending ? "Enviando…" : "Enviar a soporte"}
      </button>
    </form>
  );
}

/** Respuesta del usuario dentro de su pedido. */
export function TicketReplyForm({ ticketId, closed }: { ticketId: string; closed: boolean }) {
  const [state, formAction, pending] = useActionState(replySupportTicket, {});
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state]);

  return (
    <form ref={formRef} action={formAction} className="space-y-3">
      <input type="hidden" name="ticketId" value={ticketId} />
      <textarea
        name="body"
        required
        maxLength={4000}
        rows={4}
        placeholder={closed ? "Si escribís, el pedido se vuelve a abrir." : "Escribí tu respuesta…"}
        className={`${fieldClasses} resize-y py-3 leading-6`}
      />
      <ErrorText state={state} />
      <div className="flex justify-end">
        <button type="submit" disabled={pending} className={buttonClasses("primary", "md")}>
          {pending ? "Enviando…" : closed ? "Reabrir y enviar" : "Enviar"}
        </button>
      </div>
    </form>
  );
}
