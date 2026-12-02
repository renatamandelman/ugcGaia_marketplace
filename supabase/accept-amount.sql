-- ============================================
-- GaiaUGC — Monto a pagar elegido al aceptar (entre mínimo y máximo del brief)
-- Ejecutar DESPUÉS de campaign-accounts.sql
-- ============================================

create or replace function public.ensure_collaboration(
  p_application_id uuid,
  p_amount numeric default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_creator uuid;
  v_creator_name text;
  v_campaign uuid;
  v_brand uuid;
  v_title text;
  v_description text;
  v_category text;
  v_deliverables text;
  v_deadline date;
  v_budget_min numeric;
  v_budget_max numeric;
  v_amount numeric;
  v_commission numeric;
  v_creator_amount numeric;
  v_collaboration uuid;
begin
  select a.creator_id, a.campaign_id, c.brand_id, c.title, c.description,
         c.category, c.deliverables, c.deadline, c.budget_min, c.budget_max,
         p.full_name
    into v_creator, v_campaign, v_brand, v_title, v_description,
         v_category, v_deliverables, v_deadline, v_budget_min, v_budget_max,
         v_creator_name
  from public.applications a
  join public.campaigns c on c.id = a.campaign_id
  join public.profiles p on p.id = a.creator_id
  where a.id = p_application_id;

  if v_brand is null then
    raise exception 'La postulación no existe';
  end if;

  select id into v_collaboration
  from public.collaborations
  where application_id = p_application_id;

  if v_collaboration is not null then
    return v_collaboration;
  end if;

  v_amount := round(coalesce(p_amount, v_budget_min), 2);

  if v_amount is null or v_amount <= 0 then
    raise exception 'El monto de la colaboración es inválido';
  end if;

  -- La marca elige cuánto pagar, pero dentro del rango que publicó.
  if v_amount < v_budget_min
     or v_amount > greatest(v_budget_min, coalesce(v_budget_max, v_budget_min)) then
    raise exception 'El monto tiene que estar entre USD % y USD % (el rango del brief)',
      v_budget_min, greatest(v_budget_min, coalesce(v_budget_max, v_budget_min));
  end if;

  v_commission := round(v_amount * 0.06, 2);
  v_creator_amount := v_amount - v_commission;

  insert into public.collaborations (
    campaign_id, application_id, brand_id, creator_id,
    amount, commission_amount, creator_amount, brief_snapshot, deadline
  )
  values (
    v_campaign, p_application_id, v_brand, v_creator,
    v_amount, v_commission, v_creator_amount,
    jsonb_build_object(
      'title', v_title,
      'description', v_description,
      'category', v_category,
      'deliverables', v_deliverables,
      'deadline', v_deadline,
      'budget_min', v_budget_min,
      'budget_max', v_budget_max
    ),
    v_deadline
  )
  returning id into v_collaboration;

  -- Si la campaña no tiene saldo, campaign_entry corta todo (rollback).
  perform public.campaign_entry(
    v_campaign, 'hold', v_amount, -v_amount, v_amount,
    'Retenido para ' || coalesce(v_creator_name, 'el creador'),
    v_collaboration, null
  );

  return v_collaboration;
end;
$$;
