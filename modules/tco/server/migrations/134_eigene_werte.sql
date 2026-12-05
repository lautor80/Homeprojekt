-- Eigene Werte (Vorstand → Eigene Werte): Kennzahlen, Diagramme und Tabellen aus freigegebenen Tabellen selbst definieren.
-- Code: modules/tco/server/werte/, Doku: docs/werte/README.md

-- Freigaben der Datenquellen (Administration → Einstellungen → Eigene Werte: Datenquellen). Tabellen ohne Zeile sind gesperrt.
-- gesperrt = gesperrte Spalten (null = Vorgabe: Kontaktdaten, Namen, Freitexte); Bankdaten, Kennwörter und Schlüssel sind
-- unabhängig davon immer gesperrt (modules/tco/server/werte/quellen.ts).
create table if not exists tco.werte_quellen (
  tabelle       text primary key,
  name          text,
  freigegeben   boolean not null default false,
  leserecht     text,
  gesperrt      text[],
  feldtexte     jsonb not null default '{}'::jsonb,
  geaendert_am  timestamptz not null default now(),
  geaendert_von text
);
comment on table tco.werte_quellen is 'Eigene Werte: freigegebene Datenquellen, Leserecht, gesperrte Felder, Feldtexte';
select core.enable_audit('tco.werte_quellen', 'WERTE_QUELLE', 'tabelle', '', 'geaendert_am,geaendert_von');

-- Definitionen: Quelle, Kennzahlen, Filter, Zeitraum, Gruppierung, berechnete Felder, Ausgabe (JSON, siehe werte/modell.ts)
create table if not exists tco.werte_definitionen (
  id            serial primary key,
  name          text not null,
  beschreibung  text,
  quelle        text not null,
  definition    jsonb not null,
  angelegt_am   timestamptz not null default now(),
  angelegt_von  text,
  geaendert_am  timestamptz,
  geaendert_von text
);
comment on table tco.werte_definitionen is 'Eigene Werte: Definitionen (Katalog der Präsentationen: EW_<id>, EW_<id>_<n>)';
select core.enable_audit('tco.werte_definitionen', 'WERTE_DEF', 'id', '', 'angelegt_am,geaendert_am,geaendert_von');

-- Anfangs freigegeben (Entscheidung des Vorstands): Mitglieder (ohne Bank- und Kontaktdaten), Hallenbuchungen, Finanzbuchungen,
-- Clubhaus (Umsätze je Monat, Verkäufe), Trainingsstunden. Leserecht = Anzeigerecht der zugehörigen App.
insert into tco.werte_quellen (tabelle, name, freigegeben, leserecht, gesperrt, geaendert_von) values
  ('mitglieder',  'Mitglieder',                         true, 'tco.mitglieder:display', null, 'Migration 134'),
  ('bookings',    'Hallenbuchungen',                    true, 'tco.halle:display',      null, 'Migration 134'),
  ('fibuchungen', 'Finanzbuchungen',                    true, 'tco.fi:display',         null, 'Migration 134'),
  ('forderungen', 'Clubhaus: Umsätze je Monat',         true, 'tco.clubhaus:display',   null, 'Migration 134'),
  ('vz_posten',   'Clubhaus: Verkäufe (Verzehr)',       true, 'tco.verzehr:display',    null, 'Migration 134'),
  ('jrueckm',     'Trainingsstunden (Jugendtraining)',  true, 'tco.jt:display',         null, 'Migration 134')
on conflict (tabelle) do nothing;

-- Rechte: Definieren und Ansehen für den Vorstand (Rollen mit „Vorstandssitzungen protokollieren“), Datenquellen freigeben für
-- Rollen mit den Vereinsstammdaten. In der Rollenpflege änderbar.
insert into core.role_permissions (role_id, permission)
select distinct role_id, p.permission from core.role_permissions, (values ('tco.werte:display'), ('tco.werte:edit')) as p(permission)
 where core.role_permissions.permission = 'tco.vorstand:edit'
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select distinct role_id, p.permission from core.role_permissions, (values ('tco.werte:display'), ('tco.werte:admin')) as p(permission)
 where core.role_permissions.permission = 'tco.stammdaten:edit'
on conflict do nothing;
