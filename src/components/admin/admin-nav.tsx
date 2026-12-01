"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/components/ui/utils";

const tabs = [
  { href: "/admin", label: "Resumen" },
  { href: "/admin/support", label: "Soporte" },
  { href: "/admin/collaborations", label: "Colaboraciones" },
  { href: "/admin/disputes", label: "Disputas" },
  { href: "/admin/campaigns", label: "Campañas" },
  { href: "/admin/users", label: "Usuarios" },
  { href: "/admin/withdrawals", label: "Retiros" },
  { href: "/admin/emails", label: "Mails" },
];

export function AdminNav({ badges }: { badges: Record<string, number> }) {
  const pathname = usePathname();

  return (
    <nav className="-mx-5 flex gap-1.5 overflow-x-auto px-5 pb-1 sm:mx-0 sm:px-0">
      {tabs.map((tab) => {
        const active =
          tab.href === "/admin" ? pathname === "/admin" : pathname.startsWith(tab.href);
        const count = badges[tab.href] ?? 0;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={cn(
              "flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium transition-colors",
              active
                ? "bg-brand text-white shadow-sm"
                : "bg-white text-taupe ring-1 ring-inset ring-bone hover:bg-paper-deep hover:text-ink"
            )}
          >
            {tab.label}
            {count > 0 ? (
              <span
                className={cn(
                  "rounded-full px-1.5 text-[11px] font-bold",
                  active ? "bg-white/20 text-white" : "bg-amber-100 text-amber-800"
                )}
              >
                {count}
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
