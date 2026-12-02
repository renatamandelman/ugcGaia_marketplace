-- ============================================
-- GaiaUGC — Material del brief: link y/o PDF (opcionales)
-- El PDF se sube al bucket "media" (carpeta briefs/).
-- ============================================

alter table public.campaigns
  add column if not exists brief_link text,
  add column if not exists brief_pdf_url text;
