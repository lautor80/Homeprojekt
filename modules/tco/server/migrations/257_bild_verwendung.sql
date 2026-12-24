-- Vereinsfotos in Beiträgen (23.12.2026): Herkunft merken, damit die Auswahl „schon verwendet“ zeigt und Immich das Schlagwort bekommt
alter table tco.pub_bilder add column if not exists immich_id text;
create index if not exists pub_bilder_immich on tco.pub_bilder (immich_id) where immich_id is not null;
-- Schlagwörter, die das Portal in Immich gesetzt hat – nur diese nimmt es auch wieder weg
create table if not exists tco.bild_schlagwort (
  immich_id  text not null,
  schlagwort text not null,
  primary key (immich_id, schlagwort)
);
