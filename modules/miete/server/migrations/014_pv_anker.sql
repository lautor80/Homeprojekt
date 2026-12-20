-- Balkonkraftwerk: Tageswerte direkt aus der Anker-Cloud abrufen (20.12.2026, Torsten) – zusätzlich zum CSV-Import.
-- Zugang je Haus (am besten ein zweites Anker-Konto, dem die Anlage in der App freigegeben ist). Passwort im Klartext wie die
-- übrigen Server-Zugänge (Entscheidung Torsten 19.12.2026), nie an die Oberfläche ausgeliefert.
create table miete.pv_anker (
  objekt_id      int primary key references miete.objekt(id) on delete cascade,
  email          text not null,
  passwort       text not null,
  server         text not null default 'eu' check (server in ('eu', 'com')),
  land           text not null default 'DE',
  site_id        text,                       -- Anlage („Site“) im Anker-Konto; leer = die einzige
  site_name      text,
  aktiv          boolean not null default true,
  token          text, user_id text, token_bis timestamptz,
  letzter_abruf  timestamptz,
  letzter_fehler text,
  updated_at     timestamptz not null default now()
);

-- Herkunft je Tag: 'csv' (Export der App, maßgeblich) oder 'anker' (Abruf). Ein CSV-Import ersetzt abgerufene Tage,
-- abgerufene Tage ersetzen nie importierte.
alter table miete.pv_tage add column quelle text not null default 'csv' check (quelle in ('csv', 'anker'));
