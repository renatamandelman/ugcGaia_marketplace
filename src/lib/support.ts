import type { SupportCategory, SupportStatus } from "@/lib/db-types";

export const supportCategoryLabel: Record<SupportCategory, string> = {
  general: "Consulta general",
  payments: "Pagos y saldo",
  collaboration: "Una colaboración",
  campaign: "Una campaña",
  account: "Mi cuenta",
  bug: "Algo no funciona",
};

export const supportStatusLabel: Record<SupportStatus, string> = {
  open: "Esperando respuesta",
  answered: "Respondido",
  closed: "Cerrado",
};

export const supportStatusTone: Record<SupportStatus, string> = {
  open: "bg-gold/25 text-ink",
  answered: "bg-brand/10 text-brand",
  closed: "bg-paper-deep text-taupe",
};

export function isSupportCategory(value: unknown): value is SupportCategory {
  return typeof value === "string" && value in supportCategoryLabel;
}

export function formatSupportDate(iso: string): string {
  return new Date(iso).toLocaleString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}
