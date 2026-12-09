-- Vereinsdokumente (09.12.2026): Satzung, Beitrags- und Platzordnung, MV-Protokolle … stehen in „Hilfe und Videos“ in einem eigenen
-- Bereich „Vereinsdokumente“ statt zwischen den Erklärvideos. Sichtbarkeit wie bei der Hilfe: ohne App für alle, sonst für alle mit einer
-- dieser Apps. art = 'hilfe' (Erklärvideo/Anleitung) oder 'dokument' (Vereinsdokument; nicht am Knopf „Hilfe“ der Apps).
alter table core.hilfe_videos add column if not exists art text not null default 'hilfe';
do $$ begin
  alter table core.hilfe_videos add constraint hilfe_videos_art_check check (art in ('hilfe', 'dokument'));
exception when duplicate_object then null; end $$;
comment on column core.hilfe_videos.art is 'hilfe = Erklärvideo/Anleitung, dokument = Vereinsdokument (eigener Bereich in Hilfe und Videos)';
