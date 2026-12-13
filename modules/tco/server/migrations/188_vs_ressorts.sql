-- Issue 687: Zuständigkeiten im Vorstand (docs/tco/vorstand-ressorts.md). Ressorts mit zuständigem Vorstandsmitglied und
-- Vertretung, dazu Betragsgrenzen: bis zur Ressortgrenze entscheidet das Ressort allein, darüber braucht es einen Beschluss
-- (bis zur Grenze der Umlaufbeschlüsse online, darüber in der Sitzung). Die Geschäftsordnung selbst liegt als PDF in den
-- Vereinsdokumenten – hier steht nur, was das Portal zum Vorschlagen und Hinweisen braucht.
create table if not exists tco.vs_ressorts (
  id               serial primary key,
  name             text not null check (btrim(name) <> ''),
  beschreibung     text,                                                  -- Aufgabenbereich in Stichworten
  adrnr            text,                                                  -- zuständiges Vorstandsmitglied (tco.mitglieder)
  vertretung_adrnr text,                                                  -- vertritt bei Abwesenheit
  betrag_max       numeric(12, 2) check (betrag_max is null or betrag_max >= 0),  -- leer = allgemeine Ressortgrenze
  position         int  not null default 0,
  aktiv            boolean not null default true,
  erstellt_am      timestamptz not null default now(),
  erstellt_von     text,
  geaendert_am     timestamptz not null default now(),
  geaendert_von    text,
  constraint vs_ressorts_vertretung_ck check (vertretung_adrnr is null or vertretung_adrnr is distinct from adrnr)
);
create unique index if not exists vs_ressorts_name_uq on tco.vs_ressorts (lower(btrim(name)));
select core.enable_audit('tco.vs_ressorts', 'VS_RESSORT', 'id', '', 'geaendert_am,geaendert_von');

-- allgemeine Grenze „ein Ressort entscheidet allein bis“; leer = wie die Grenze der Umlaufbeschlüsse (umlauf_betrag_max)
alter table tco.vs_cfg add column if not exists ressort_betrag_max numeric(12, 2) check (ressort_betrag_max is null or ressort_betrag_max >= 0);

-- Thema: Ressort (Zuständigkeit) und voraussichtlicher Betrag – daraus der Hinweis, wer entscheiden darf
alter table tco.vs_themen add column if not exists ressort_id int references tco.vs_ressorts (id) on delete set null;
alter table tco.vs_themen add column if not exists betrag numeric(12, 2) check (betrag is null or betrag >= 0);
create index if not exists vs_themen_ressort on tco.vs_themen (ressort_id) where ressort_id is not null;

-- Startwerte (nur beim ersten Mal): übliche Ressorts ohne Person – im Reiter „Zuständigkeiten“ anpassen
insert into tco.vs_ressorts (name, beschreibung, position)
select v.name, v.beschreibung, v.position
  from (values ('Finanzen', 'Kasse, Beiträge, Rechnungen, Haushalt', 10), ('Sport', 'Mannschaften, Spielbetrieb, Turniere, Bälle', 20),
               ('Jugend', 'Jugendtraining, Jugendmannschaften, Ferienangebote', 30), ('Anlage', 'Plätze, Halle, Clubhaus, Instandhaltung', 40)) as v(name, beschreibung, position)
 where not exists (select 1 from tco.vs_ressorts);
