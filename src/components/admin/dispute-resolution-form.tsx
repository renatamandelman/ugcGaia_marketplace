"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { resolveDispute } from "@/app/admin/actions";
import { cn } from "@/components/ui/utils";
import { resolutionLabel, splitPayment } from "@/lib/disputes";
import { formatMoney } from "@/lib/format";
import type { DisputeResolution } from "@/lib/db-types";

const options: { value: DisputeResolution; when: string }[] = [
  { value: "release", when: "La entrega cumple el brief." },
  { value: "refund", when: "No hubo entrega o no sirve." },
  { value: "split", when: "Cumplió una parte." },
  { value: "continue", when: "Se puede arreglar: siguen trabajando." },
];

function SubmitButton({ label, disabled }: { label: string; disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending || disabled}
      className="rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50"
    >
      {pending ? "Resolviendo…" : label}
    </button>
  );
}

/** El admin elige la salida y ve cuánto recibe cada parte antes de confirmar. */
export function DisputeResolutionForm({
  disputeId,
  amount,
}: {
  disputeId: string;
  amount: number;
}) {
  const [resolution, setResolution] = useState<DisputeResolution | null>(null);
  const [share, setShare] = useState(String(Math.round(amount * 50) / 100));

  const shareValue = Number(share.replace(",", "."));
  const shareValid = Number.isFinite(shareValue) && shareValue >= 1 && shareValue < amount;
  const gross =
    resolution === "release" ? amount : resolution === "split" && shareValid ? shareValue : 0;
  const parts = splitPayment(amount, gross);
  const movesMoney = resolution !== null && resolution !== "continue";
  const ready = resolution !== null && (resolution !== "split" || shareValid);

  return (
    <form
      action={resolveDispute}
      onSubmit={(event) => {
        if (movesMoney && !window.confirm("¿Confirmás la resolución? Mueve la plata y no se puede deshacer.")) {
          event.preventDefault();
        }
      }}
      className="mt-4 space-y-4 border-t border-bone pt-4"
    >
      <input type="hidden" name="disputeId" value={disputeId} />

      <fieldset>
        <legend className="text-sm font-semibold text-ink">¿Qué pasa con el pago?</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {options.map((option) => (
            <label
              key={option.value}
              className={cn(
                "cursor-pointer rounded-xl border p-3 transition-colors has-focus-visible:ring-2 has-focus-visible:ring-brand/40",
                resolution === option.value
                  ? "border-brand bg-brand/5 ring-1 ring-brand"
                  : "border-bone hover:bg-paper"
              )}
            >
              <input
                type="radio"
                name="resolution"
                value={option.value}
                required
                checked={resolution === option.value}
                onChange={() => setResolution(option.value)}
                className="sr-only"
              />
              <span className="block text-sm font-semibold text-ink">
                {resolutionLabel[option.value]}
              </span>
              <span className="mt-0.5 block text-xs text-taupe">{option.when}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {resolution === "split" ? (
        <label className="block max-w-xs">
          <span className="text-sm font-medium text-ink">
            Parte del creador, antes de comisión (USD)
          </span>
          <input
            name="creatorGross"
            type="number"
            inputMode="decimal"
            min={1}
            max={amount - 0.01}
            step="0.01"
            required
            value={share}
            onChange={(event) => setShare(event.target.value)}
            className="input-field mt-1.5"
          />
          {!shareValid ? (
            <span className="mt-1 block text-xs font-medium text-red-600">
              Tiene que ser de al menos USD 1 y menor a {formatMoney(amount)}.
            </span>
          ) : null}
        </label>
      ) : null}

      {ready ? (
        movesMoney ? (
          <dl className="grid gap-3 rounded-xl bg-paper p-3 text-sm sm:grid-cols-3">
            {[
              ["Cobra el creador", parts.creatorNet],
              ["Vuelve a la campaña", parts.backToCampaign],
              ["Comisión Gaia", parts.commission],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-taupe">{label}</dt>
                <dd className="font-bold text-ink">{formatMoney(Number(value))}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="rounded-xl bg-paper p-3 text-sm text-ink">
            Los {formatMoney(amount)} siguen retenidos. La colaboración sigue donde estaba
            antes de la disputa.
          </p>
        )
      ) : null}

      <label className="block">
        <span className="text-sm font-medium text-ink">Explicación para las dos partes</span>
        <textarea
          name="note"
          required
          minLength={5}
          rows={3}
          placeholder="Ej: entregó 2 de los 3 videos del brief, por eso se paga esa parte."
          className="mt-1.5 w-full rounded-xl border border-bone px-3.5 py-2.5 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
        />
      </label>

      <SubmitButton
        disabled={!ready}
        label={resolution ? `Resolver: ${resolutionLabel[resolution].toLowerCase()}` : "Elegí una resolución"}
      />
    </form>
  );
}
