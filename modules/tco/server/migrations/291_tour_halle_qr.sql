-- Club-Tour: QR-Code in der Halle (modules/tco/server/tour/halle.ts) – wer ihn während einer belegten Hallenzeit scannt und
-- bestätigt, bekommt einen Trainingspunkt. Die Bestätigung steht als Art „halle“ in tco.tour_echt (Quelle: Tag|Platz|von|bis).
alter table tco.tour_echt drop constraint if exists tour_echt_art_check;
alter table tco.tour_echt add constraint tour_echt_art_check check (art in ('buchung', 'trainer', 'sieg', 'lk', 'halle'));
create index if not exists tour_echt_halle on tco.tour_echt (quelle) where art = 'halle';

-- der gültige Code des Aushangs (genau eine Zeile); „Neuer Code“ ersetzt ihn, der alte Aushang gilt dann nicht mehr
create table if not exists tco.tour_halle_code (
  id    boolean primary key default true check (id),
  code  text not null,
  seit  timestamptz not null default now(),
  von   text
);
comment on table tco.tour_halle_code is 'Club-Tour: Code im QR-Code des Hallen-Aushangs';
