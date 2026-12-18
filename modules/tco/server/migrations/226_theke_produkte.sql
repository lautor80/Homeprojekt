-- Theke wie ein Kassensystem (18.12.2026, Mockup Konzepte/theke-produkte):
--  - Anzeigegruppen (Bier, Alkoholfrei, Warme Speisen …) mit Symbol und Reihenfolge. Sie sind nur für die Anzeige an der Theke
--    und in „Mein Verzehr“; die Rubrik (Schlüsselbereich 100/200/300 für die Buchhaltung) bleibt unverändert.
--    Je Rubrik gibt es eine Standardgruppe für Produkte ohne eigene Gruppe.
--  - Produktangaben, die nicht vom Preis abhängen (tco.produkte ist nach Gültigkeit versioniert): Gruppe, Reihenfolge,
--    ausverkauft, an der Theke / in „Mein Verzehr“ zeigen, Auswahlgruppen. Bild als kleine Vorschau in eigener Tabelle.
--  - Auswahlgruppen für Speisen (Beilage, Extras) mit Optionen und Aufpreis; die gewählten Optionen stehen als Text
--    in tco.vz_posten.zusatz, der Aufpreis ist im Preis der Position enthalten.
--  - Kassensturz: Zwischensturz (Übergabe an den nächsten Thekendienst) oder Abschluss, Zählliste nach Scheinen und
--    Münzen, Soll je Zahlart und die Bestätigung der Abgabe durch den Kassenwart.

create table if not exists tco.vz_gruppe (
  id           serial primary key,
  name         text not null,
  symbol       text not null default '',
  reihenfolge  int not null default 0,
  rubrik       text unique check (rubrik in ('G', 'S', 'X')),   -- Standardgruppe der Rubrik (Produkte ohne Gruppe)
  aktiv        boolean not null default true
);
select core.enable_audit('tco.vz_gruppe', 'VZ_GRUPPE', 'id');
insert into tco.vz_gruppe (name, symbol, reihenfolge, rubrik)
select * from (values ('Getränke', '🥤', 10, 'G'), ('Speisen', '🍽️', 20, 'S'), ('Sonstiges', '🎾', 30, 'X')) v
 where not exists (select 1 from tco.vz_gruppe);

create table if not exists tco.vz_artikel (
  prod_key     text primary key,
  gruppe_id    int references tco.vz_gruppe (id) on delete set null,
  reihenfolge  int not null default 0,
  ausverkauft  boolean not null default false,
  theke        boolean not null default true,
  mein_verzehr boolean not null default true
);
select core.enable_audit('tco.vz_artikel', 'VZ_ARTIKEL', 'prod_key');

create table if not exists tco.vz_artikel_bild (
  prod_key   text primary key,
  bild       bytea not null,
  mime       text not null,
  immich_id  text,
  stand      timestamptz not null default now()
);

create table if not exists tco.vz_auswahl (
  id           serial primary key,
  name         text not null,
  pflicht      boolean not null default false,   -- genau/mindestens eine Option muss gewählt werden
  mehrfach     boolean not null default false,   -- mehrere Optionen möglich (Extras) statt genau einer (Beilage)
  reihenfolge  int not null default 0
);
select core.enable_audit('tco.vz_auswahl', 'VZ_AUSWAHL', 'id');

create table if not exists tco.vz_auswahl_option (
  id           serial primary key,
  auswahl_id   int not null references tco.vz_auswahl (id) on delete cascade,
  text         text not null,
  aufpreis     numeric(15,2) not null default 0,
  reihenfolge  int not null default 0
);
select core.enable_audit('tco.vz_auswahl_option', 'VZ_AUSWAHL', 'id');

create table if not exists tco.vz_artikel_auswahl (
  id          serial primary key,
  prod_key    text not null,
  auswahl_id  int not null references tco.vz_auswahl (id) on delete cascade,
  reihenfolge int not null default 0,
  unique (prod_key, auswahl_id)
);
select core.enable_audit('tco.vz_artikel_auswahl', 'VZ_ARTIKEL', 'id');

alter table tco.vz_posten add column if not exists zusatz text;

alter table tco.vz_kassenbericht add column if not exists art text not null default 'ABSCHLUSS' check (art in ('ABSCHLUSS', 'ZWISCHEN'));
alter table tco.vz_kassenbericht add column if not exists stueckelung jsonb;      -- {"50": 1, "20": 2, …, "kleingeld": 3.40}
alter table tco.vz_kassenbericht add column if not exists zahlarten jsonb;        -- Soll je Zahlart seit dem letzten Abschluss
alter table tco.vz_kassenbericht add column if not exists bestaetigt_von text;    -- Kassenwart: Abgabe erhalten
alter table tco.vz_kassenbericht add column if not exists bestaetigt_am timestamptz;
