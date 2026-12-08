"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { applyToCampaign } from "@/app/campaigns/actions";
import { Button, ButtonLink } from "@/components/ui/button";
import { CheckIcon } from "@/components/ui/icons";

interface ApplyButtonProps {
  campaignId: string;
  campaignTitle: string;
  isAuthenticated: boolean;
  /** Estado de la postulación si el creador ya aplicó a esta campaña. */
  applicationStatus?: "pending" | "accepted" | "rejected" | null;
  /** La campaña no recibe postulaciones (completa o cerrada). */
  closed?: boolean;
  /** Quien mira es una marca o admin: no puede postularse. */
  notCreator?: boolean;
}

const appliedLabel = {
  pending: "Ya te postulaste · esperando respuesta",
  accepted: "Tu postulación fue aceptada",
  rejected: "Ya te postulaste · no fue seleccionada",
} as const;

export function ApplyButton({
  campaignId,
  campaignTitle,
  isAuthenticated,
  applicationStatus = null,
  closed = false,
  notCreator = false,
}: ApplyButtonProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [applied, setApplied] = useState(false);

  function handleApply() {
    setError("");
    startTransition(async () => {
      const result = await applyToCampaign(campaignId);
      if (result && "error" in result) {
        setError(result.error ?? "");
        return;
      }
      setApplied(true);
      router.refresh();
    });
  }

  if (applied) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
        <CheckIcon width={16} height={16} />
        Postulación enviada a {campaignTitle}.
      </div>
    );
  }

  // Ya aplicó: el botón queda deshabilitado con el estado de su postulación.
  if (applicationStatus) {
    return (
      <Button variant="secondary" size="lg" className="w-full" disabled>
        <CheckIcon width={16} height={16} />
        {appliedLabel[applicationStatus]}
      </Button>
    );
  }

  if (closed) {
    return (
      <Button variant="secondary" size="lg" className="w-full" disabled>
        Postulaciones cerradas
      </Button>
    );
  }

  if (notCreator) {
    return (
      <Button variant="secondary" size="lg" className="w-full" disabled>
        Solo los creadores pueden aplicar
      </Button>
    );
  }

  if (!isAuthenticated) {
    return (
      <ButtonLink href={`/login?next=/campaigns/${campaignId}`} variant="primary" size="lg" className="w-full">
        Ingresá para aplicar
      </ButtonLink>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <Button
        variant="primary"
        size="lg"
        className="w-full"
        onClick={handleApply}
        disabled={pending}
      >
        {pending ? "Enviando postulación..." : "Aplicar como creador"}
      </Button>
      {error ? (
        <p className="text-center text-sm font-medium text-red-600">{error}</p>
      ) : null}
    </div>
  );
}