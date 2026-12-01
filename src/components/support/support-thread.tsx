import { cn } from "@/components/ui/utils";
import { formatSupportDate } from "@/lib/support";
import type { SupportMessageRow } from "@/lib/db-types";

/** Conversación de un pedido de soporte. `viewer` define de qué lado va cada burbuja. */
export function SupportThread({
  messages,
  viewer,
  userName,
}: {
  messages: SupportMessageRow[];
  viewer: "user" | "admin";
  userName: string;
}) {
  return (
    <ol className="space-y-3">
      {messages.map((message) => {
        const mine = viewer === "admin" ? message.from_admin : !message.from_admin;
        return (
          <li key={message.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
            <div
              className={cn(
                "max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-6",
                mine ? "bg-brand text-white" : "border border-bone bg-white text-ink"
              )}
            >
              <p className={cn("text-[11px] font-semibold", mine ? "text-white/75" : "text-taupe")}>
                {message.from_admin ? "Equipo de Gaia" : userName} ·{" "}
                {formatSupportDate(message.created_at)}
              </p>
              <p className="mt-1 whitespace-pre-line">{message.body}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
