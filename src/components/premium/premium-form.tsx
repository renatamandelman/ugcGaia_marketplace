"use client";

import { useActionState, useState, useTransition } from "react";
import {
  cancelPremium,
  reactivatePremium,
  startPremiumCheckout,
  type PremiumState,
  type SubscriptionActionState,
} from "@/app/premium/actions";
import { buttonClasses } from "@/components/ui/button";
import { formatDeadlineDate } from "@/lib/format";

interface PremiumFormProps {
  active: boolean;
  /** Fecha hasta la que el plan está pago (ISO). */
  premiumUntil?: string | null;
  /** Si está programada la baja, fecha en la que termina (ISO). */
  cancelAt?: string | null;
}

function shortDate(iso: string | null | undefined): string {
  return iso ? formatDeadlineDate(iso.slice(0, 10)) : "";
}

export function PremiumForm({ active, premiumUntil, cancelAt }: PremiumFormProps) {
  const [state, formAction, pending] = useActionState<PremiumState, FormData>(
    startPremiumCheckout,
    {}
  );
  const [result, setResult] = useState<SubscriptionActionState>({});
  const [changing, startChange] = useTransition();
  const [confirmingCancel, setConfirmingCancel] = useState(false);

  if (active) {
    const run = (action: () => Promise<SubscriptionActionState>) =>
      startChange(async () => {
        setResult(await action());
        setConfirmingCancel(false);
      });

    return (
      <div className="space-y-3">
        <div className="rounded-xl bg-white/10 px-4 py-3 text-sm">
          {cancelAt ? (
            <>
              <p className="font-semibold">Renovación cancelada</p>
              <p className="mt-0.5 text-white/75">
                Seguís siendo Premium hasta el {shortDate(cancelAt)}. No se te
                va a cobrar más.
              </p>
            </>
          ) : (
            <>
              <p className="font-semibold">Tu cuenta es Premium</p>
              <p className="mt-0.5 text-white/75">
                {premiumUntil
                  ? `Se renueva sola el ${shortDate(premiumUntil)}.`
                  : "Se renueva sola cada mes."}
              </p>
            </>
          )}
        </div>

        {result.error ? (
          <p role="alert" className="rounded-xl bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700">
            {result.error}
          </p>
        ) : null}
        {result.ok ? (
          <p className="rounded-xl bg-white/15 px-3.5 py-2.5 text-sm font-medium">
            {result.ok}
          </p>
        ) : null}

        {cancelAt ? (
          <button
            type="button"
            disabled={changing}
            onClick={() => run(reactivatePremium)}
            className={buttonClasses("secondary", "md", "w-full")}
          >
            {changing ? "Guardando…" : "Reactivar renovación"}
          </button>
        ) : confirmingCancel ? (
          <div className="rounded-xl bg-white/10 p-3 text-sm">
            <p>¿Cancelar la renovación? Mantenés los beneficios hasta el final del mes pago.</p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                disabled={changing}
                onClick={() => run(cancelPremium)}
                className="flex-1 rounded-lg bg-white px-3 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:opacity-60"
              >
                {changing ? "Cancelando…" : "Sí, cancelar"}
              </button>
              <button
                type="button"
                disabled={changing}
                onClick={() => setConfirmingCancel(false)}
                className="flex-1 rounded-lg px-3 py-2 text-sm font-semibold text-white/80 hover:text-white"
              >
                Volver
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmingCancel(true)}
            className="w-full rounded-lg px-3 py-2 text-sm font-semibold text-white/75 underline-offset-2 transition-colors hover:text-white hover:underline"
          >
            Cancelar suscripción
          </button>
        )}
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-3">
      {state.error ? (
        <p
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700"
        >
          {state.error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={pending}
        className={buttonClasses("primary", "lg", "w-full")}
      >
        {pending ? "Redirigiendo a Stripe…" : "Suscribirme por USD 19/mes"}
      </button>

      <p className="text-center text-[11px] leading-4 text-white/70">
        Suscripción mensual en modo prueba. Se renueva sola y la podés cancelar
        desde esta página cuando quieras.
      </p>
    </form>
  );
}
