import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { NavigationTracker } from "@/components/navigation/back-link";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { createClient } from "@/lib/supabase/server";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "GaiaUGC — Marketplace de micro-creadores UGC",
    template: "%s · GaiaUGC",
  },
  description:
    "El marketplace que conecta micro-creadores de contenido UGC con marcas pequeñas y medianas. Briefs claros, contratos automáticos, pagos protegidos y métricas reales.",
  icons: {
    icon: "/logo/logo.png",
  },
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let unreadMessages = 0;
  let unreadNotifications = 0;
  let isAdmin = false;
  let adminOnly = false;
  let userRole: string | null = null;
  let unreadSupport = 0;
  let suspension: { reason: string | null } | null = null;

  if (user) {
    const [messagesResult, activityResult, statusResult, roleResult, supportResult] = await Promise.all([
      supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .eq("type", "message_received")
        .is("read_at", null),
      supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .neq("type", "message_received")
        .is("read_at", null),
      supabase.rpc("my_account_status").maybeSingle<{
        is_admin: boolean;
        suspended_at: string | null;
        suspension_reason: string | null;
      }>(),
      supabase.from("profiles").select("role").eq("id", user.id).maybeSingle(),
      supabase
        .from("support_tickets")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .eq("user_unread", true),
    ]);

    unreadMessages = messagesResult.count ?? 0;
    unreadNotifications = activityResult.count ?? 0;
    isAdmin = statusResult.data?.is_admin === true;
    userRole = roleResult.data?.role ?? null;
    adminOnly = isAdmin && userRole === "admin";
    unreadSupport = supportResult.count ?? 0;
    if (statusResult.data?.suspended_at) {
      suspension = { reason: statusResult.data.suspension_reason };
    }
  }

  return (
    <html
      lang="es"
      data-scroll-behavior="smooth"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <NavigationTracker isBrand={userRole === "brand"} />
        <Navbar
          user={user}
          unreadMessages={unreadMessages}
          unreadNotifications={unreadNotifications}
          adminOnly={adminOnly}
          unreadSupport={unreadSupport}
        />
        {suspension ? (
          <div className="border-b border-red-200 bg-red-50 px-5 py-3 text-center text-sm text-red-800">
            <strong>Tu cuenta está suspendida.</strong>{" "}
            {suspension.reason ? `Motivo: ${suspension.reason}. ` : ""}
            No podés publicar, postularte ni enviar mensajes mientras dure la
            suspensión.
          </div>
        ) : null}
        <main className="flex-1">{children}</main>
        <Footer />
      </body>
    </html>
  );
}