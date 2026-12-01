import Link from "next/link";
import { flashFrom, requireAdmin } from "@/lib/admin";
import { setUserSuspension } from "@/app/admin/actions";
import { AdminFlash } from "@/components/admin/flash";
import { Avatar } from "@/components/ui/avatar";
import { formatDeadlineDate } from "@/lib/format";
import { sanitizeSearchTerm } from "@/lib/creators";

const roleLabel: Record<string, string> = { creator: "Creador", brand: "Marca", admin: "Cuenta admin" };

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const { user, admin } = await requireAdmin();

  const q = typeof params.q === "string" ? params.q : "";
  const role = params.role === "creator" || params.role === "brand" ? params.role : "";
  const status = params.status === "suspended" ? "suspended" : "";

  let query = admin
    .from("profiles")
    .select("id, full_name, handle, role, plan, avatar_url, created_at, suspended_at, suspension_reason")
    .order("created_at", { ascending: false })
    .limit(200);

  if (role) query = query.eq("role", role);
  if (status) query = query.not("suspended_at", "is", null);
  const term = sanitizeSearchTerm(q);
  if (term) query = query.or(`full_name.ilike.%${term}%,handle.ilike.%${term}%`);

  const [{ data: profiles }, { data: usersPage }, { data: adminRows }] = await Promise.all([
    query,
    admin.auth.admin.listUsers({ perPage: 1000 }),
    admin.from("admins").select("user_id"),
  ]);

  const emailById = new Map((usersPage?.users ?? []).map((u) => [u.id, u.email ?? ""]));
  const adminIds = new Set((adminRows ?? []).map((row) => row.user_id as string));
  const returnTo = `/admin/users?${new URLSearchParams(
    Object.entries({ q, role, status }).filter(([, v]) => v)
  ).toString()}`;

  return (
    <div>
      <AdminFlash {...flashFrom(params)} />

      <form className="flex flex-wrap items-end gap-3 rounded-2xl border border-bone bg-white p-4">
        <label className="flex min-w-[220px] flex-1 flex-col gap-1">
          <span className="text-xs font-semibold text-taupe">Buscar</span>
          <input
            name="q"
            defaultValue={q}
            placeholder="Nombre o handle"
            className="input-field"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-taupe">Rol</span>
          <select name="role" defaultValue={role} className="input-field">
            <option value="">Todos</option>
            <option value="creator">Creadores</option>
            <option value="brand">Marcas</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-taupe">Estado</span>
          <select name="status" defaultValue={status} className="input-field">
            <option value="">Todos</option>
            <option value="suspended">Suspendidos</option>
          </select>
        </label>
        <button
          type="submit"
          className="h-11 rounded-xl bg-brand px-5 text-sm font-semibold text-white hover:bg-brand-hover"
        >
          Filtrar
        </button>
      </form>

      <p className="mt-4 text-sm text-taupe">{(profiles ?? []).length} usuarios</p>

      <ul className="mt-2 divide-y divide-bone/60 overflow-hidden rounded-2xl border border-bone bg-white">
        {(profiles ?? []).map((profile) => {
          const suspended = Boolean(profile.suspended_at);
          const isSelf = profile.id === user.id;
          return (
            <li key={profile.id} className="flex flex-col gap-3 p-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <Avatar name={profile.full_name || "?"} src={profile.avatar_url} size="sm" />
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
                    {profile.full_name || "Sin nombre"}
                    <span className="rounded-full bg-paper-deep px-2 py-0.5 text-[11px] font-medium text-taupe">
                      {roleLabel[profile.role] ?? profile.role}
                    </span>
                    {profile.plan === "premium" ? (
                      <span className="rounded-full bg-gold/30 px-2 py-0.5 text-[11px] font-bold text-clay">
                        Premium
                      </span>
                    ) : null}
                    {adminIds.has(profile.id) ? (
                      <span className="rounded-full bg-brand/10 px-2 py-0.5 text-[11px] font-bold text-brand">
                        Admin
                      </span>
                    ) : null}
                    {suspended ? (
                      <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700">
                        Suspendido
                      </span>
                    ) : null}
                  </p>
                  <p className="truncate text-xs text-taupe">
                    {emailById.get(profile.id) || "sin mail"}
                    {profile.handle ? ` · @${profile.handle}` : ""} · alta{" "}
                    {formatDeadlineDate(String(profile.created_at).slice(0, 10))}
                  </p>
                  {suspended && profile.suspension_reason ? (
                    <p className="mt-1 text-xs text-red-700">Motivo: {profile.suspension_reason}</p>
                  ) : null}
                  {profile.role === "creator" ? (
                    <Link
                      href={`/profile/portfolio/${profile.id}`}
                      target="_blank"
                      className="text-xs font-semibold text-brand hover:text-brand-deep"
                    >
                      Ver portfolio ↗
                    </Link>
                  ) : null}
                </div>
              </div>

              {isSelf ? null : suspended ? (
                <form action={setUserSuspension}>
                  <input type="hidden" name="userId" value={profile.id} />
                  <input type="hidden" name="suspend" value="0" />
                  <input type="hidden" name="returnTo" value={returnTo} />
                  <button
                    type="submit"
                    className="rounded-lg bg-brand/10 px-3 py-2 text-xs font-semibold text-brand hover:bg-brand/20"
                  >
                    Reactivar cuenta
                  </button>
                </form>
              ) : (
                <form action={setUserSuspension} className="flex w-full gap-2 lg:w-auto">
                  <input type="hidden" name="userId" value={profile.id} />
                  <input type="hidden" name="suspend" value="1" />
                  <input type="hidden" name="returnTo" value={returnTo} />
                  <input
                    name="reason"
                    required
                    minLength={5}
                    placeholder="Motivo de la suspensión"
                    className="h-9 min-w-0 flex-1 rounded-lg border border-bone px-3 text-xs outline-none focus:border-brand lg:w-56"
                  />
                  <button
                    type="submit"
                    className="shrink-0 rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
                  >
                    Suspender
                  </button>
                </form>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
