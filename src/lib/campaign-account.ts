import type {
  CampaignAccountRow,
  CampaignTransactionKind,
} from "@/lib/db-types";

/** Límites de una carga de saldo por Stripe (USD). */
export const FUNDING_MIN_USD = 5;
export const FUNDING_MAX_USD = 20000;

export const transactionKindLabel: Record<CampaignTransactionKind, string> = {
  deposit: "Carga de saldo",
  hold: "Retenido en escrow",
  release: "Pago liberado",
  refund: "Devolución de escrow",
  transfer_in: "Transferencia recibida",
  transfer_out: "Transferencia enviada",
  card_refund: "Reembolso a tarjeta",
  adjustment: "Ajuste",
  migration: "Migración",
};

/** Cuenta vacía para campañas que todavía no tienen fila (o migración sin correr). */
export function emptyAccount(campaignId: string, brandId: string): CampaignAccountRow {
  return {
    campaign_id: campaignId,
    brand_id: brandId,
    available: 0,
    held: 0,
    deposited: 0,
    released: 0,
    refunded_out: 0,
    updated_at: new Date().toISOString(),
  };
}

/** Normaliza los numeric de Postgres (llegan como string o number). */
export function toAccount(row: Partial<CampaignAccountRow> | null | undefined, campaignId: string, brandId: string): CampaignAccountRow {
  if (!row) return emptyAccount(campaignId, brandId);
  return {
    campaign_id: row.campaign_id ?? campaignId,
    brand_id: row.brand_id ?? brandId,
    available: Number(row.available ?? 0),
    held: Number(row.held ?? 0),
    deposited: Number(row.deposited ?? 0),
    released: Number(row.released ?? 0),
    refunded_out: Number(row.refunded_out ?? 0),
    updated_at: row.updated_at ?? new Date().toISOString(),
  };
}

/** Montos sugeridos para cargar: alcanza para 1, 2 o 3 creadores al presupuesto mínimo. */
export function fundingPresets(budgetMin: number): number[] {
  const base = Math.max(FUNDING_MIN_USD, Math.round(Number(budgetMin) || 0));
  return [base, base * 2, base * 3].filter(
    (value, index, all) => value <= FUNDING_MAX_USD && all.indexOf(value) === index
  );
}

/** Mensaje de error del RPC que indica falta de fondos en la campaña. */
export function isInsufficientFundsError(message: string): boolean {
  return /saldo insuficiente/i.test(message);
}
