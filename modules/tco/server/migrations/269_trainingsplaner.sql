-- Trainingsplaner (Platzverwaltung → Training & Sperrzeiten → Wochenplan): feste Belegungen werden um das ergänzt, was die
-- zentrale Planung braucht. Jeder Zeitraum bleibt eine Zeile in tco.platzbelegungen – alles, was feste Belegungen liest
-- (Buchungskalender, Statistik, Abos), funktioniert unverändert weiter.
alter table tco.platzbelegungen
  add column if not exists ferien_frei boolean not null default false,  -- an trainingsfreien Tagen (Trainingsplan) ist der Platz frei
  add column if not exists entwurf     boolean not null default false,  -- geplant, noch nicht veröffentlicht (dann aktiv = false)
  add column if not exists gruppe      text,                            -- Trainingsgruppe, nur in der Verwaltung sichtbar
  add column if not exists training_id int;                             -- gleiche Nummer = Zeiträume desselben Trainings; leer = einzeln
create index if not exists platzbelegungen_training_idx on tco.platzbelegungen (training_id) where training_id is not null;

-- Trainer je Zeitraum, wahlweise nur für einen Teil der Laufzeit (Datum) oder der Uhrzeit. Vorgabe für die Stundenprüfung
-- der Abrechnung Jugendtraining.
create table if not exists tco.platzbelegung_trainer (
  id          serial primary key,
  belegung_id int  not null references tco.platzbelegungen(id) on delete cascade,
  adrnr       text not null,
  datum_von   date,
  datum_bis   date,
  zeit_von    time,
  zeit_bis    time,                                                     -- 00:00 = Mitternacht
  check (datum_von is null or datum_bis is null or datum_bis >= datum_von),
  check ((zeit_von is null) = (zeit_bis is null))
);
create index if not exists platzbelegung_trainer_idx on tco.platzbelegung_trainer (belegung_id);
select core.enable_audit('tco.platzbelegung_trainer', 'PLATZBELEGUNG', 'belegung_id,id');
