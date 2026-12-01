"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  BadgeCheckIcon,
  EditIcon,
  FileTextIcon,
  LifeBuoyIcon,
  MailIcon,
  ShieldIcon,
  SparklesIcon,
  StarIcon,
  UsersIcon,
  WalletIcon,
  VideoIcon,
  XIcon,
} from "@/components/ui/icons";
import { markNotificationRead } from "@/app/notifications/actions";
import type { NotificationRow, NotificationType } from "@/lib/db-types";

const wallet = <WalletIcon width={18} height={18} />;
const check = <BadgeCheckIcon width={18} height={18} />;
const cross = <XIcon width={18} height={18} />;
const shield = <ShieldIcon width={18} height={18} />;
const star = <StarIcon width={18} height={18} />;

const icons: Record<NotificationType, React.ReactNode> = {
  new_brief_match: <SparklesIcon width={18} height={18} />,
  brief_available: <FileTextIcon width={18} height={18} />,
  application_received: <UsersIcon width={18} height={18} />,
  application_accepted: check,
  application_rejected: cross,
  deliverable_submitted: <VideoIcon width={18} height={18} />,
  changes_requested: <EditIcon width={18} height={18} />,
  deliverable_approved: check,
  collaboration_cancelled: cross,
  payment_released: wallet,
  campaign_funded: wallet,
  card_refund: wallet,
  withdrawal_requested: wallet,
  withdrawal_paid: wallet,
  premium_activated: star,
  premium_renewed: star,
  premium_payment_failed: star,
  premium_cancelled: star,
  dispute_opened: shield,
  dispute_resolved: shield,
  account_suspended: shield,
  account_restored: shield,
  campaign_moderated: shield,
  support_ticket: <LifeBuoyIcon width={18} height={18} />,
  support_reply: <LifeBuoyIcon width={18} height={18} />,
  message_received: <MailIcon width={18} height={18} />,
};

const iconStyles: Record<NotificationType, string> = {
  new_brief_match: "bg-sky-50 text-sky-700",
  brief_available: "bg-sky-50 text-sky-700",
  application_received: "bg-mint-light/50 text-brand",
  application_accepted: "bg-lime/30 text-brand",
  application_rejected: "bg-red-50 text-red-600",
  deliverable_submitted: "bg-violet-50 text-violet-700",
  changes_requested: "bg-amber-50 text-amber-700",
  deliverable_approved: "bg-lime/30 text-brand",
  collaboration_cancelled: "bg-red-50 text-red-600",
  payment_released: "bg-lime/30 text-brand",
  campaign_funded: "bg-mint-light/50 text-brand",
  card_refund: "bg-paper-deep text-brand-deep",
  withdrawal_requested: "bg-paper-deep text-brand-deep",
  withdrawal_paid: "bg-lime/30 text-brand",
  premium_activated: "bg-gold/25 text-clay",
  premium_renewed: "bg-gold/25 text-clay",
  premium_payment_failed: "bg-red-50 text-red-600",
  premium_cancelled: "bg-paper-deep text-taupe",
  dispute_opened: "bg-amber-50 text-amber-700",
  dispute_resolved: "bg-mint-light/50 text-brand",
  account_suspended: "bg-red-50 text-red-600",
  account_restored: "bg-lime/30 text-brand",
  campaign_moderated: "bg-amber-50 text-amber-700",
  support_ticket: "bg-sky-50 text-sky-700",
  support_reply: "bg-sky-50 text-sky-700",
  message_received: "bg-paper-deep text-brand-deep",
};

function formatWhen(iso: string): string {
  const date = new Date(iso);
  const diffMs = Date.now() - date.getTime();
  const minutes = Math.floor(diffMs / 60000);

  if (minutes < 1) return "ahora";
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `hace ${days} d`;

  return date.toLocaleDateString("es-AR", {
    day: "numeric",
    month: "short",
  });
}

export function NotificationItem({
  notification,
}: {
  notification: NotificationRow;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const unread = !notification.read_at;

  const open = () => {
    startTransition(async () => {
      if (unread) {
        await markNotificationRead(notification.id);
      }

      if (notification.link) {
        router.push(notification.link);
      } else {
        router.refresh();
      }
    });
  };

  return (
    <li className="border-b border-bone/60 last:border-b-0">
      <button
        type="button"
        onClick={open}
        disabled={pending}
        className={`flex w-full items-start gap-3 px-5 py-4 text-left transition-colors hover:bg-paper/60 disabled:opacity-70 ${
          unread ? "bg-mint-light/10" : ""
        }`}
      >
        <span
          className={`mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl ${iconStyles[notification.type]}`}
        >
          {icons[notification.type]}
        </span>

        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span
              className={`truncate text-sm ${
                unread ? "font-semibold text-ink" : "font-medium text-taupe"
              }`}
            >
              {notification.title}
            </span>
            {unread ? (
              <span className="size-2 shrink-0 rounded-full bg-mint" />
            ) : null}
            <span className="ml-auto shrink-0 text-xs text-taupe/80">
              {formatWhen(notification.created_at)}
            </span>
          </span>
          {notification.body ? (
            <span className="mt-0.5 line-clamp-2 block text-sm leading-5 text-taupe">
              {notification.body}
            </span>
          ) : null}
        </span>
      </button>
    </li>
  );
}
