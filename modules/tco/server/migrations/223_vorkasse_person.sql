-- Vorkasse je Person (17.12.2026, Wunsch Torsten): Kennzeichen am Mitglied bzw. Hallenkunden (Adressnummer, Hallenkunden 99 + ZUID).
-- Kein Eintrag = Standard (Einstellung „Vorkasse für Hallenbuchungen“). IMMER: Vorkasse bei jeder eigenen Hallenbuchung, auch für
-- Mitglieder und auch bei Einstellung „aus“ (sofern ein Anbieter bereitsteht). NIE: nie Vorkasse.

create table if not exists tco.vorkasse_person (
  adrnr text primary key,
  art text not null check (art in ('IMMER', 'NIE')),
  geaendert_am timestamptz not null default now(),
  geaendert_von text
);
select core.enable_audit('tco.vorkasse_person', 'VORKASSE_PERSON', 'adrnr');
