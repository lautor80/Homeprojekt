-- App „Doppel-Check“ (Sport, 25.12.2026, Torsten): bisherige Doppel der Gegner aus nuLiga für die Mannschaftsführer. Nur Aktive
-- und Senioren. Gespeichert wird ohne Löschfrist (Entscheidung Torsten, 25.12.2026).

-- Spielrunden in nuLiga („Verband 2026“, „STB Winter 2025/2026“); gesperrt = nuLiga zeigt Namen nur nach Anmeldung
create table if not exists tco.dc_runden (
  runde       text primary key,
  status      text not null check (status in ('gelesen', 'gesperrt', 'leer')),
  gelesen_am  timestamptz not null default now()
);

-- Gruppen einer Runde; konkurrenz = Kurzform („herren 40“), null = noch nicht gelesen oder nicht erkannt
create table if not exists tco.dc_gruppen (
  runde       text not null references tco.dc_runden(runde) on delete cascade,
  gruppe      text not null,
  titel       text not null default '',
  konkurrenz  text,
  gelesen_am  timestamptz,
  primary key (runde, gruppe)
);

-- Begegnungen aller Gruppen (nur Mannschaften, keine Personen); den Spielbericht lädt der Lauf nur für Gegner unserer Mannschaften
create table if not exists tco.dc_begegnungen (
  id           serial primary key,
  runde        text not null,
  gruppe       text not null,
  konkurrenz   text,
  datum        date not null,
  heim         text not null,
  gast         text not null,
  heim_verein  text not null,
  gast_verein  text not null,
  meeting      text,
  status       text not null default 'offen' check (status in ('offen', 'geladen', 'gesperrt', 'leer')),
  versuche     int  not null default 0,
  doppel       int  check (doppel in (2, 3)),
  einzel_heim  int,
  einzel_gast  int,
  geladen_am   timestamptz,
  unique (runde, gruppe, heim, gast),
  foreign key (runde, gruppe) references tco.dc_gruppen(runde, gruppe) on delete cascade
);
create index if not exists dc_begegnungen_heim on tco.dc_begegnungen (heim_verein, konkurrenz);
create index if not exists dc_begegnungen_gast on tco.dc_begegnungen (gast_verein, konkurrenz);

-- gespielte Doppel; keys = vergleichbare Schreibweise der Namen (Reihenfolge Vor-/Nachname egal)
create table if not exists tco.dc_doppel (
  begegnung_id int  not null references tco.dc_begegnungen(id) on delete cascade,
  nr           int  not null,
  heim         text[] not null,
  gast         text[] not null,
  heim_keys    text[] not null,
  gast_keys    text[] not null,
  sieger       text check (sieger in ('a', 'b')),
  saetze       text not null default '',
  primary key (begegnung_id, nr)
);
create index if not exists dc_doppel_heim on tco.dc_doppel using gin (heim_keys);
create index if not exists dc_doppel_gast on tco.dc_doppel using gin (gast_keys);

-- Rechte: Mannschaftsführer sehen die Gegner ihrer Mannschaften, der Sportwart alle
insert into core.role_permissions (role_id, permission)
select distinct r.id, 'tco.doppelcheck:display' from core.roles r
 where r.id in ('MANNSCHAFTSFUEHRER', 'SPORTWART') or lower(trim(r.name)) = 'sportwart'
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select distinct r.id, 'tco.doppelcheck:alle' from core.roles r
 where r.id = 'SPORTWART' or lower(trim(r.name)) = 'sportwart'
on conflict do nothing;
