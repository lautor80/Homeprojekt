-- Abos und Alarme zu Cockpits (BI-Stufe B3, 09.12.2026): persönliche Meldungen unter der Glocke (core.benachrichtigungen),
-- keine Mail. Abo = Kennzahlen eines Cockpits wöchentlich/monatlich; Alarm = Kennzahl über/unter einer Schwelle.
-- cockpit_id 0 = Standard-Cockpit „Verein“ (kein Datensatz in tco.cockpits) – darum kein Fremdschlüssel; der tägliche Job
-- räumt Abos verschwundener Cockpits ab. Persönliche Einstellung wie „gelesen“: kein Änderungsbeleg.
create table if not exists tco.cockpit_abos (
  id serial primary key,
  user_id uuid not null references core.users(id) on delete cascade,
  art text not null check (art in ('ABO', 'ALARM')),
  cockpit_id integer not null,
  -- ABO
  rhythmus text check (rhythmus in ('WOCHE', 'MONAT')),
  -- ALARM: Kennzahl (Schlüssel des Katalogs) und Schwelle
  schluessel text,
  titel text not null default '',
  bedingung text check (bedingung in ('UEBER', 'UNTER')),
  schwelle numeric,
  aktiv boolean not null default true,
  letzte_meldung date,
  letzter_zustand boolean,
  letzter_wert text,
  angelegt_am timestamptz not null default now(),
  check ((art = 'ABO' and rhythmus is not null) or (art = 'ALARM' and schluessel is not null and bedingung is not null and schwelle is not null))
);
create index if not exists cockpit_abos_user on tco.cockpit_abos (user_id);
create unique index if not exists cockpit_abos_ein_abo on tco.cockpit_abos (user_id, cockpit_id) where art = 'ABO';
comment on table tco.cockpit_abos is 'Cockpits: Abos (Kennzahlen regelmäßig) und Alarme (Schwelle) je Benutzer – Meldung nur unter der Glocke';
