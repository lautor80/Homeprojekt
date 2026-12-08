-- Themenparkplatz: Themen zusammenführen und wieder trennen. Das zusammengeführte Thema bleibt mit Beschreibung, Anlagen,
-- Schritten und Anmerkungen unverändert erhalten und verweist nur auf das Hauptthema; trennen setzt den Verweis zurück.
alter table tco.vs_themen add column if not exists zusammengefuehrt_in  int references tco.vs_themen(id) on delete set null;
alter table tco.vs_themen add column if not exists zusammengefuehrt_am  timestamptz;
alter table tco.vs_themen add column if not exists zusammengefuehrt_von text;
alter table tco.vs_themen drop constraint if exists vs_themen_nicht_in_sich;
alter table tco.vs_themen add constraint vs_themen_nicht_in_sich check (zusammengefuehrt_in is distinct from id);
create index if not exists vs_themen_zusammengefuehrt_idx on tco.vs_themen (zusammengefuehrt_in) where zusammengefuehrt_in is not null;
