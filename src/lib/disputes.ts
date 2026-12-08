import { formatMoney } from "@/lib/format";
import type { DisputeResolution, DisputeRow } from "@/lib/db-types";

/** Comisión de la plataforma: tiene que coincidir con collaborations.commission_rate. */
export const COMMISSION_RATE = 0.06;

export const resolutionLabel: Record<DisputeResolution, string> = {
  release: "Pago completo al creador",
  refund: "Pago devuelto a la campaña",
  split: "Pago dividido",
  continue: "La colaboración continúa",
};

const cents = (value: number) => Math.round(value * 100) / 100;

/** Cómo se reparte un pago si al creador le corresponde `gross` (antes de comisión). */
export function splitPayment(amount: number, gross: number) {
  const commission = cents(gross * COMMISSION_RATE);
  return {
    creatorNet: cents(gross - commission),
    commission,
    backToCampaign: cents(amount - gross),
  };
}

/** Resultado de una disputa resuelta, en una frase para las dos partes. */
export function disputeOutcome(dispute: DisputeRow): string {
  switch (dispute.resolution) {
    case "release":
      return "El pago completo se liberó al creador, menos la comisión.";
    case "refund":
      return "El pago completo volvió a la cuenta de la campaña.";
    case "split": {
      const gross = Number(dispute.creator_gross ?? 0);
      const parts = splitPayment(Number(dispute.original_amount ?? 0), gross);
      return `El creador cobró ${formatMoney(parts.creatorNet)} y ${formatMoney(parts.backToCampaign)} volvieron a la cuenta de la campaña (comisión: ${formatMoney(parts.commission)}).`;
    }
    case "continue":
      return "No se movió plata: la colaboración siguió en curso con el pago retenido.";
    default:
      return "";
  }
}
