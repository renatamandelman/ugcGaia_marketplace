import { BackLink } from "@/components/navigation/back-link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { formatBudgetRange, deadlineLabel, formatDeadlineDate } from "@/lib/format";
import { Avatar } from "@/components/ui/avatar";
import { StatusBadge, CategoryBadge } from "@/components/ui/badge";
import { PremiumBadge } from "@/components/ui/premium-badge";
import { ButtonLink } from "@/components/ui/button";
import { ApplyButton } from "@/components/apply-button";
import { CampaignOwnerActions } from "@/components/campaigns/owner-actions";
import {
  ClockIcon,
  DollarIcon,
  VideoIcon,
  CheckIcon,
} from "@/components/ui/icons";

interface CampaignDetailPageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata(): Promise<Metadata> {
  return { title: "Detalle de campaña" };
}

export default async function CampaignDetailPage({
  params,
}: CampaignDetailPageProps) {
  const { id } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: row } = await supabase
    .from("campaigns")
    .select(
      "id, brand_id, title, description, category, budget_min, budget_max, deliverables, deadline, status, tags, image_url, brief_link, brief_pdf_url, created_at, profiles(full_name, plan, avatar_url)"
    )
    .eq("id", id)
    .single();

  if (!row) notFound();

  // ¿Quién mira? Si es un creador que ya aplicó, el botón queda deshabilitado.
  const [{ data: viewer }, { data: myApplication }] = user
    ? await Promise.all([
        supabase.from("profiles").select("role").eq("id", user.id).maybeSingle(),
        supabase
          .from("applications")
          .select("id, status")
          .eq("campaign_id", id)
          .eq("creator_id", user.id)
          .maybeSingle(),
      ])
    : [{ data: null }, { data: null }];

  const { data: myCollaboration } =
    myApplication?.status === "accepted"
      ? await supabase
          .from("collaborations")
          .select("id")
          .eq("application_id", myApplication.id)
          .maybeSingle()
      : { data: null };

  type BrandRelation =
  | { full_name: string | null; plan?: string | null; avatar_url?: string | null }
  | { full_name: string | null; plan?: string | null; avatar_url?: string | null }[]
  | null;

function brandAvatar(relation: BrandRelation): string | null {
  const entry = Array.isArray(relation) ? relation[0] : relation;
  return entry?.avatar_url ?? null;
}

function brandName(relation: BrandRelation): string {
  const entry = Array.isArray(relation) ? relation[0] : relation;
  return entry?.full_name ?? "Marca";
}

function brandIsPremium(relation: BrandRelation): boolean {
  const entry = Array.isArray(relation) ? relation[0] : relation;
  return entry?.plan === "premium";
}

const campaign = {
    ...row,
    brand: brandName(row.profiles as BrandRelation),
    brandPremium: brandIsPremium(row.profiles as BrandRelation),
    brandAvatar: brandAvatar(row.profiles as BrandRelation),
  };
  const closed = campaign.status !== "open";
  const isOwner = user != null && campaign.brand_id === user.id;
  const tags: string[] = campaign.tags ?? [];

  const deliverables: string[] = campaign.deliverables
    ? campaign.deliverables
        .split("\n")
        .map((d: string) => d.trim())
        .filter((d: string) => d !== "")
    : [];

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-10 sm:px-8 sm:py-14">
      <BackLink
        href={isOwner ? "/profile" : "/campaigns"}
        label={isOwner ? "Volver al panel" : "Volver a campañas"}
      />

      <div className="mt-6 grid gap-10 lg:grid-cols-[1.5fr_1fr]">
        {/* Main column */}
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <CategoryBadge category={campaign.category} />
            <StatusBadge status={campaign.status} />
          </div>

          <h1 className="mt-4 text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
            {campaign.title}
          </h1>

          {tags.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-1.5">
              {tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full bg-brand/10 px-2.5 py-1 text-xs font-semibold text-brand"
                >
                  #{tag}
                </span>
              ))}
            </div>
          )}

          <div className="mt-4 flex items-center gap-2.5">
            <Avatar name={campaign.brand} size="md" src={campaign.brandAvatar} />
            <div>
              <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-ink">
                {campaign.brand}
                {campaign.brandPremium ? <PremiumBadge /> : null}
              </p>
              <p className="text-xs text-taupe">
                Marca verificada · {campaign.category}
              </p>
            </div>
          </div>

          {campaign.image_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={campaign.image_url}
              alt={campaign.title}
              className="mt-8 max-h-[420px] w-full rounded-2xl border border-bone object-cover"
            />
          ) : null}

          <div className="mt-8 space-y-8">
            <div>
              <h2 className="text-lg font-semibold tracking-tight text-ink">
                El brief
              </h2>
              <p className="mt-3 text-base leading-8 text-taupe">
                {campaign.description}
              </p>
            </div>

            {campaign.brief_link || campaign.brief_pdf_url ? (
              <div>
                <h2 className="text-lg font-semibold tracking-tight text-ink">
                  Material del brief
                </h2>
                <p className="mt-1 text-sm text-taupe">
                  Guía, referencias y detalles que preparó la marca.
                </p>
                <div className="mt-4 flex flex-wrap gap-3">
                  {campaign.brief_pdf_url ? (
                    <a
                      href={campaign.brief_pdf_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-2 rounded-xl border border-bone bg-white px-4 py-3 text-sm font-semibold text-ink shadow-sm transition-colors hover:border-brand/50 hover:text-brand"
                    >
                      📄 Abrir PDF del brief
                    </a>
                  ) : null}
                  {campaign.brief_link ? (
                    <a
                      href={campaign.brief_link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 rounded-xl border border-bone bg-white px-4 py-3 text-sm font-semibold text-ink shadow-sm transition-colors hover:border-brand/50 hover:text-brand"
                    >
                      🔗 Abrir link del brief ↗
                    </a>
                  ) : null}
                </div>
              </div>
            ) : null}

            {deliverables.length > 0 ? (
              <div>
                <h2 className="text-lg font-semibold tracking-tight text-ink">
                  Entregables
                </h2>
                <ul className="mt-4 space-y-3">
                  {deliverables.map((deliverable) => (
                    <li key={deliverable} className="flex items-start gap-3">
                      <span className="mt-1 flex size-5 shrink-0 items-center justify-center rounded-full bg-paper-deep text-taupe">
                        <CheckIcon width={12} height={12} />
                      </span>
                      <span className="text-sm leading-6 text-taupe">
                        {deliverable}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </div>

        {/* Sticky sidebar */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="rounded-2xl border border-bone bg-white p-6 shadow-sm">
            <dl className="space-y-5">
              <div className="flex items-center justify-between">
                <dt className="flex items-center gap-2 text-sm text-taupe">
                  <DollarIcon width={16} height={16} />
                  Presupuesto por creador
                </dt>
                <dd className="text-xl font-semibold text-ink">
                  {formatBudgetRange(
                    campaign.budget_min,
                    campaign.budget_max
                  )}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="flex items-center gap-2 text-sm text-taupe">
                  <ClockIcon width={16} height={16} />
                  Deadline
                </dt>
                <dd className="text-sm font-medium text-ink">
                  {campaign.deadline ? (
                    <span className="flex flex-col items-end">
                      <span>{formatDeadlineDate(campaign.deadline)}</span>
                      <span className="text-xs font-normal text-taupe">
                        {deadlineLabel(campaign.deadline)}
                      </span>
                    </span>
                  ) : (
                    "Sin fecha límite"
                  )}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="flex items-center gap-2 text-sm text-taupe">
                  <VideoIcon width={16} height={16} />
                  Publicada
                </dt>
                <dd className="text-sm font-medium text-ink">
                  {new Date(campaign.created_at).toLocaleDateString("es-AR", {
                    day: "numeric",
                    month: "short",
                  })}
                </dd>
              </div>
            </dl>

            <div className="mt-6 border-t border-bone pt-6">
              {isOwner ? (
                <>
                  <CampaignOwnerActions campaignId={campaign.id} />
                  <p className="mt-3 text-center text-xs leading-5 text-taupe">
                    Esta es tu campaña: podés editarla o eliminarla.
                  </p>
                </>
              ) : (
                <>
                  {myCollaboration ? (
                    <ButtonLink
                      href={`/collaborations/${myCollaboration.id}`}
                      size="lg"
                      className="w-full"
                    >
                      Ver mi colaboración
                    </ButtonLink>
                  ) : (
                  <ApplyButton
                    campaignId={campaign.id}
                    campaignTitle={campaign.title}
                    isAuthenticated={Boolean(user)}
                    applicationStatus={myApplication?.status ?? null}
                    closed={closed}
                    notCreator={Boolean(viewer) && viewer?.role !== "creator"}
                  />
                  )}
                  <p className="mt-3 text-center text-xs leading-5 text-taupe">
                    {myCollaboration
                      ? "Tu postulación fue aceptada: seguí desde la colaboración."
                      : myApplication
                      ? "Te avisamos por notificación cuando la marca responda."
                      : closed
                        ? "Esta campaña ya no acepta aplicaciones."
                        : user
                          ? "La marca recibe tu perfil y tu portfolio."
                          : "¿No tenés cuenta? Registrate como creador para aplicar."}
                  </p>
                </>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}