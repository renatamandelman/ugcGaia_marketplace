"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { deleteCampaign } from "@/app/campaigns/actions";
import { buttonClasses } from "@/components/ui/button";
import { EditIcon, TrashIcon, WalletIcon } from "@/components/ui/icons";

interface CampaignOwnerActionsProps {
  campaignId: string;
  redirectTo?: string;
}

/** Controles de la marca dueña sobre su campaña: estado de cuenta, editar y eliminar. */
export function CampaignOwnerActions({
  campaignId,
  redirectTo,
}: CampaignOwnerActionsProps) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="flex flex-col items-end gap-1.5">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Link
          href={`/campaigns/${campaignId}/account`}
          className={buttonClasses("secondary", "sm")}
        >
          <WalletIcon width={14} height={14} />
          Estado de cuenta
        </Link>

        <Link
          href={`/campaigns/${campaignId}/edit`}
          className={buttonClasses("secondary", "sm")}
        >
          <EditIcon width={14} height={14} />
          Editar
        </Link>

        <form
          action={() => {
            setError(null);
            startTransition(async () => {
              const result = await deleteCampaign(campaignId, redirectTo);
              if (result?.error) setError(result.error);
            });
          }}
        >
          <button
            type="submit"
            disabled={pending}
            onClick={(e) => {
              if (!window.confirm("¿Eliminar esta campaña? Esta acción no se puede deshacer y borra sus postulaciones.")) {
                e.preventDefault();
              }
            }}
            className={buttonClasses(
              "ghost",
              "sm",
              "text-red-600 hover:bg-red-50 hover:text-red-700 disabled:opacity-60"
            )}
          >
            <TrashIcon width={14} height={14} />
            {pending ? "Eliminando..." : "Eliminar"}
          </button>
        </form>
      </div>
      {error ? (
        <p role="alert" className="max-w-sm text-right text-xs font-medium text-red-600">
          {error}
        </p>
      ) : null}
    </div>
  );
}
