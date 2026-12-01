import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin";
import { AdminNav } from "@/components/admin/admin-nav";

export const metadata: Metadata = {
  title: "Superadmin",
  robots: { index: false, follow: false },
};

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const { admin } = await requireAdmin();

  // Pendientes que el admin tiene que atender (badges de las pestañas).
  const [disputes, withdrawals, failedEmails, support] = await Promise.all([
    admin.from("disputes").select("id", { count: "exact", head: true }).eq("status", "open"),
    admin.from("withdrawals").select("id", { count: "exact", head: true }).eq("status", "pending"),
    admin.from("notifications").select("id", { count: "exact", head: true }).eq("email_status", "failed"),
    admin.from("support_tickets").select("id", { count: "exact", head: true }).eq("admin_unread", true),
  ]);

  return (
    <div className="mx-auto w-full max-w-7xl px-5 py-8 sm:px-8 sm:py-10">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-clay">
            Superadmin
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">
            Panel de control de Gaia
          </h1>
        </div>
      </div>
      <AdminNav
        badges={{
          "/admin/support": support.count ?? 0,
          "/admin/disputes": disputes.count ?? 0,
          "/admin/withdrawals": withdrawals.count ?? 0,
          "/admin/emails": failedEmails.count ?? 0,
        }}
      />
      <div className="mt-6">{children}</div>
    </div>
  );
}
