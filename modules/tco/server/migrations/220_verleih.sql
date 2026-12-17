-- Verleih an Mitglieder (Issue #810, 17.12.2026): Inventargegenstände wie Ballmaschine und Leihschläger reservieren Mitglieder
-- selbst; Ausleihe und Rückgabe laufen per QR-Code am Gegenstand, das Inventar (inv_ausleihe) läuft mit. Ist der Preis des
-- verknüpften Produkts > 0, entsteht nach der Rückgabe eine Position in der Hallenabrechnung. Defekt bei Rückgabe legt eine
-- Schadensmeldung an und sperrt den Gegenstand für den Verleih, bis sie erledigt ist.
alter table tco.inv_gegenstand add column if not exists ausleihbar boolean not null default false;
alter table tco.inv_gegenstand add column if not exists verleih_prod_key text;                 -- Produkt (Produkte und Preise), Preis 0 oder höher
alter table tco.inv_gegenstand add column if not exists verleih_minuten int not null default 60 check (verleih_minuten between 15 and 10080);
alter table tco.inv_gegenstand add column if not exists ablageort text;                         -- wo man ihn abholt, z. B. „Geräteraum Halle“
alter table tco.inv_gegenstand add column if not exists verleih_meldung_id int references tco.ih_meldung (id) on delete set null;  -- Sperre bis zur Erledigung
alter table tco.inv_gegenstand add column if not exists verleih_gesperrt boolean not null default false;  -- Sperre ohne Meldung (Verwalter hebt sie auf)

create table if not exists tco.verleih_reservierung (
  id            serial primary key,
  gegenstand_id int  not null references tco.inv_gegenstand (id) on delete restrict,
  menge         int  not null default 1 check (menge >= 1),
  adrnr         text not null,
  benutzer_id   uuid references core.users (id) on delete set null,
  name          text not null,
  von           timestamptz not null,
  bis           timestamptz not null,
  status        text not null default 'RESERVIERT' check (status in ('RESERVIERT', 'AUSGELIEHEN', 'ZURUECK', 'STORNIERT', 'VERFALLEN')),
  bid           text,                                     -- mitreserviert zu dieser Platzbuchung
  ausleihe_id   bigint references tco.inv_ausleihe (id) on delete set null,
  abgeholt_am   timestamptz,
  zurueck_am    timestamptz,
  zustand       text check (zustand in ('OK', 'DEFEKT')),
  meldung_id    int references tco.ih_meldung (id) on delete set null,
  rgnr_txt      text,
  rgpos         int,
  erinnert_am   timestamptz,
  angelegt_am   timestamptz not null default now(),
  check (bis > von)
);
create index if not exists verleih_reservierung_zeit on tco.verleih_reservierung (gegenstand_id, von, bis) where status in ('RESERVIERT', 'AUSGELIEHEN');
select core.enable_audit('tco.verleih_reservierung', 'VERLEIH', 'gegenstand_id,id', '', 'angelegt_am');

create table if not exists tco.verleih_verlauf (
  id               serial primary key,
  reservierung_id  int not null references tco.verleih_reservierung (id) on delete cascade,
  am               timestamptz not null default now(),
  von              text not null,
  aktion           text not null,
  text             text not null
);

-- nur Mitglieder (keine Gäste): wie „Meine Mitgliedschaft“
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'tco.verleih:edit' from core.role_permissions where permission = 'tco.meinedaten:edit'
on conflict do nothing;
