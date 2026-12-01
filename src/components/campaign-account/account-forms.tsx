"use client";

import { useActionState, useState } from "react";
import {
  refundToCard,
  startCampaignFunding,
  transferFunds,
  applyBrandCredit,
  type AccountFormState,
} from "@/app/campaigns/[id]/account/actions";
import { buttonClasses } from "@/components/ui/button";
import { cn } from "@/components/ui/utils";
import { FUNDING_MAX_USD, FUNDING_MIN_USD } from "@/lib/campaign-account";

const amountInput =
  "h-11 w-full rounded-xl border border-bone bg-white px-4 text-sm font-semibold text-ink outline-none transition-colors focus:border-brand focus:ring-2 focus:ring-brand/20";

function Feedback({ state }: { state: AccountFormState }) {
  if (state.error) {
    return (
      <p
        role="alert"
        className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700"
      >
        {state.error}
      </p>
    );
  }
  if (state.ok) {
    return (
      <p className="rounded-xl border border-brand/20 bg-brand/10 px-3.5 py-2.5 text-sm font-semibold text-brand">
        {state.ok}
      </p>
    );
  }
  return null;
}

/** Cargar saldo en la campaña con Stripe Checkout. */
export function FundCampaignForm({
  campaignId,
  presets,
}: {
  campaignId: string;
  /** Presupuesto mínimo × 1, 2 y 3 creadores. */
  presets: number[];
}) {
  const [state, formAction, pending] = useActionState(startCampaignFunding, {});
  const [amount, setAmount] = useState(String(presets[0] ?? FUNDING_MIN_USD));

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="campaignId" value={campaignId} />
      <div>
        <span className="text-xs font-semibold uppercase tracking-wider text-taupe">
          ¿Para cuántos creadores?
        </span>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {presets.map((preset, index) => {
            const active = Number(amount) === preset;
            return (
              <button
                key={preset}
                type="button"
                onClick={() => setAmount(String(preset))}
                aria-pressed={active}
                className={cn(
                  "flex flex-col items-center rounded-xl py-2 text-sm font-semibold transition-colors",
                  active
                    ? "bg-brand text-white shadow-sm shadow-brand/25"
                    : "bg-paper text-ink ring-1 ring-inset ring-bone hover:bg-paper-deep"
                )}
              >
                ${preset}
                <span className={cn("text-[10px] font-medium", active ? "text-white/75" : "text-taupe")}>
                  {index + 1} creador{index === 0 ? "" : "es"}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <label className="block">
        <span className="text-xs font-semibold uppercase tracking-wider text-taupe">
          U otro monto (USD)
        </span>
        <input
          name="amount"
          type="number"
          inputMode="decimal"
          min={FUNDING_MIN_USD}
          max={FUNDING_MAX_USD}
          step="0.01"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          className={cn(amountInput, "mt-2")}
        />
      </label>

      <Feedback state={state} />

      <button
        type="submit"
        disabled={pending}
        className={buttonClasses("primary", "lg", "w-full")}
      >
        {pending ? "Redirigiendo a Stripe…" : "Cargar saldo con tarjeta"}
      </button>
      <p className="text-center text-[11px] leading-4 text-taupe">
        Stripe en modo prueba: tarjeta 4242 4242 4242 4242, cualquier fecha
        futura y CVC.
      </p>
    </form>
  );
}

/** Mover saldo disponible a otra campaña propia. */
export function TransferFundsForm({
  campaignId,
  available,
  campaigns,
}: {
  campaignId: string;
  available: number;
  campaigns: { id: string; title: string }[];
}) {
  const [state, formAction, pending] = useActionState(transferFunds, {});

  if (campaigns.length === 0) {
    return (
      <p className="text-sm text-taupe">
        Necesitás otra campaña para poder mover saldo.
      </p>
    );
  }

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="campaignId" value={campaignId} />
      <label className="block">
        <span className="text-xs font-semibold text-taupe">Hacia</span>
        <select
          name="toCampaignId"
          required
          defaultValue=""
          className={cn(amountInput, "mt-1 font-medium")}
        >
          <option value="" disabled>
            Elegí una campaña…
          </option>
          {campaigns.map((campaign) => (
            <option key={campaign.id} value={campaign.id}>
              {campaign.title}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="text-xs font-semibold text-taupe">Monto (USD)</span>
        <input
          name="amount"
          type="number"
          inputMode="decimal"
          min={0.01}
          max={available}
          step="0.01"
          placeholder={available.toFixed(2)}
          className={cn(amountInput, "mt-1")}
        />
      </label>
      <Feedback state={state} />
      <button
        type="submit"
        disabled={pending || available <= 0}
        className={buttonClasses("secondary", "md", "w-full")}
      >
        {pending ? "Moviendo…" : "Mover saldo"}
      </button>
    </form>
  );
}

/** Devolver saldo disponible a la tarjeta (Stripe refunds). */
export function RefundToCardForm({
  campaignId,
  maxRefundable,
}: {
  campaignId: string;
  maxRefundable: number;
}) {
  const [state, formAction, pending] = useActionState(refundToCard, {});

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="campaignId" value={campaignId} />
      <label className="block">
        <span className="text-xs font-semibold text-taupe">
          Monto (hasta USD {maxRefundable.toFixed(2)})
        </span>
        <input
          name="amount"
          type="number"
          inputMode="decimal"
          min={0.01}
          max={maxRefundable}
          step="0.01"
          placeholder={maxRefundable.toFixed(2)}
          className={cn(amountInput, "mt-1")}
        />
      </label>
      <Feedback state={state} />
      <button
        type="submit"
        disabled={pending || maxRefundable <= 0}
        className={buttonClasses("secondary", "md", "w-full")}
      >
        {pending ? "Reembolsando…" : "Reembolsar a mi tarjeta"}
      </button>
    </form>
  );
}

/** Pasar saldo a favor (wallet vieja) a esta campaña. */
export function UseCreditForm({
  campaignId,
  credit,
}: {
  campaignId: string;
  credit: number;
}) {
  const [state, formAction, pending] = useActionState(applyBrandCredit, {});

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="campaignId" value={campaignId} />
      <label className="block">
        <span className="text-xs font-semibold text-taupe">Monto (USD)</span>
        <input
          name="amount"
          type="number"
          inputMode="decimal"
          min={0.01}
          max={credit}
          step="0.01"
          placeholder={credit.toFixed(2)}
          className={cn(amountInput, "mt-1")}
        />
      </label>
      <Feedback state={state} />
      <button
        type="submit"
        disabled={pending}
        className={buttonClasses("secondary", "md", "w-full")}
      >
        {pending ? "Pasando…" : "Usar saldo a favor"}
      </button>
    </form>
  );
}
