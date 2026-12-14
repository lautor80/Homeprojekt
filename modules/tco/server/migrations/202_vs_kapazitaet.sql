-- Kapazitätsplanung im Vorstand (docs/tco/vorstand-kapazitaet.md): Belastung je Person und Monat aus Aufgaben und Projekten.
-- Gespeichert wird nur das Angebot (verfügbare Stunden); der Bedarf wird bei jedem Lesen aus tco.vs_schritte,
-- tco.hh_projekt_arbeit und tco.hh_projekt_zeit gerechnet.

-- Angebot: üblicher Wert je Person und Monat …
create table if not exists tco.vs_kapazitaet_standard (
  adrnr         text primary key,
  stunden       numeric(6, 1) not null check (stunden >= 0 and stunden <= 744),
  geaendert_am  timestamptz not null default now(),
  geaendert_von text
);
select core.enable_audit('tco.vs_kapazitaet_standard', 'VS_KAPAZITAET', 'adrnr', '', 'geaendert_am,geaendert_von');

-- … und abweichende Monate (monat = Monatserster), z. B. Urlaub mit 0 Stunden
create table if not exists tco.vs_kapazitaet (
  adrnr         text not null,
  monat         date not null check (extract(day from monat) = 1),
  stunden       numeric(6, 1) not null check (stunden >= 0 and stunden <= 744),
  geaendert_am  timestamptz not null default now(),
  geaendert_von text,
  primary key (adrnr, monat)
);
select core.enable_audit('tco.vs_kapazitaet', 'VS_KAPAZITAET', 'adrnr,monat', '', 'geaendert_am,geaendert_von');

-- Aufwand einer Aufgabe in Stunden (freiwillige Schätzung). Vorgänge mit Ressourcenplan rechnen mit dem Plan des Projekts;
-- Aufgaben ohne Schätzung zählen mit der Pauschale.
alter table tco.vs_schritte add column if not exists aufwand_std numeric(6, 1) check (aufwand_std is null or (aufwand_std >= 0 and aufwand_std <= 999));
alter table tco.vs_cfg add column if not exists aufgabe_pauschale_std numeric(5, 1) not null default 2 check (aufgabe_pauschale_std >= 0 and aufgabe_pauschale_std <= 99);
