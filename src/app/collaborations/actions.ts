"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { queueEmailDispatch } from "@/lib/email/dispatch";

export interface CollaborationActionState {
  error?: string;
  success?: string;
}

function revalidateCollaboration(id: string) {
  queueEmailDispatch();
  revalidatePath("/collaborations");
  revalidatePath(`/collaborations/${id}`);
  revalidatePath("/dashboard");
  revalidatePath("/profile");
  revalidatePath("/", "layout");
}

/** El creador registra una entrega ya subida a Storage o un link externo. */
export async function submitDeliverable(
  collaborationId: string,
  filePath: string | null,
  externalUrl: string | null,
  notes: string
): Promise<CollaborationActionState> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { error: "No autorizado" };

  const { error } = await supabase.rpc("submit_deliverable", {
    p_collaboration_id: collaborationId,
    p_file_path: filePath,
    p_external_url: externalUrl,
    p_notes: notes,
  });

  if (error) return { error: error.message };

  revalidateCollaboration(collaborationId);
  return { success: "Entrega enviada. La marca ya puede revisarla." };
}

/** La marca aprueba (libera el pago) o pide cambios. */
export async function reviewDeliverable(
  collaborationId: string,
  deliverableId: string,
  decision: "approved" | "changes_requested",
  feedback: string
): Promise<CollaborationActionState> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { error: "No autorizado" };

  const { error } = await supabase.rpc("review_deliverable", {
    p_deliverable_id: deliverableId,
    p_decision: decision,
    p_feedback: feedback,
  });

  if (error) return { error: error.message };

  revalidateCollaboration(collaborationId);
  return {
    success:
      decision === "approved"
        ? "Entrega aprobada y pago liberado."
        : "Le enviamos el pedido de cambios al creador.",
  };
}

/** La marca cancela la colaboración y recupera el pago retenido. */
export async function cancelCollaboration(
  collaborationId: string,
  reason: string
): Promise<CollaborationActionState> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { error: "No autorizado" };

  const { error } = await supabase.rpc("cancel_collaboration", {
    p_collaboration_id: collaborationId,
    p_reason: reason,
  });

  if (error) return { error: error.message };

  revalidateCollaboration(collaborationId);
  return {
    success: "Colaboración cancelada. El pago volvió a la cuenta de la campaña.",
  };
}

/**
 * Marca o creador abren una disputa: el pago queda congelado (no se puede
 * aprobar ni cancelar) hasta que un admin la resuelva.
 */
export async function openDispute(
  collaborationId: string,
  reason: string
): Promise<CollaborationActionState> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { error: "No autorizado" };

  const { error } = await supabase.rpc("open_dispute", {
    p_collaboration_id: collaborationId,
    p_reason: reason,
  });

  if (error) return { error: error.message };

  revalidateCollaboration(collaborationId);
  return {
    success:
      "Abrimos la disputa. El pago queda congelado y el equipo de Gaia te va a contactar.",
  };
}

/** La otra parte cuenta su versión antes de que el admin resuelva. */
export async function respondDispute(
  collaborationId: string,
  disputeId: string,
  response: string
): Promise<CollaborationActionState> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { error: "No autorizado" };

  const { error } = await supabase.rpc("respond_dispute", {
    p_dispute_id: disputeId,
    p_response: response,
  });

  if (error) return { error: error.message };

  revalidateCollaboration(collaborationId);
  return { success: "Enviamos tu versión al equipo de Gaia." };
}
