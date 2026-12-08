-- ============================================
-- GaiaUGC — La marca no puede cancelar si el creador ya entregó
-- Ejecutar DESPUÉS de disputes-payouts.sql
-- ============================================
-- Con una entrega subida, la marca aprueba, pide cambios o abre una disputa.
-- Cancelar (y recuperar el pago) queda solo para cuando no recibió nada.

create or replace function public.cancel_collaboration(
  p_collaboration_id uuid,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_brand uuid;
begin
  select brand_id into v_brand
  from public.collaborations
  where id = p_collaboration_id
  for update;

  if v_brand is null then
    raise exception 'La colaboración no existe';
  end if;

  if auth.uid() is null or v_brand <> auth.uid() then
    raise exception 'Solo la marca dueña puede cancelar la colaboración';
  end if;

  if public.has_open_dispute(p_collaboration_id) then
    raise exception 'Hay una disputa abierta: la resuelve el equipo de Gaia';
  end if;

  if exists (
    select 1 from public.deliverables
    where collaboration_id = p_collaboration_id
  ) then
    raise exception 'El creador ya entregó: aprobá, pedí cambios o abrí una disputa';
  end if;

  perform public.refund_collaboration_payment(
    p_collaboration_id,
    'Devolución: la marca canceló la colaboración' ||
      coalesce(' (' || nullif(btrim(p_reason), '') || ')', '')
  );
end;
$$;
