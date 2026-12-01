-- Spielpartner finden (Mein Bereich): Gesuche („Schwarzes Brett“), Zusagen darauf, Spielerprofile mit Wochenzeiten und
-- Anfragen an Spieler. Ein Gesuch reserviert keinen Platz – gebucht wird nach der Zusage in „Platz buchen“.
create table tco.sp_gesuche (
  id             bigserial primary key,
  benutzer_id    uuid not null references core.users (id) on delete cascade,
  adrnr          text not null,
  name           text not null,                 -- Anzeigename „Vorname N.“
  mitglied       boolean not null,              -- false = externer Hallennutzer (nur Halle)
  spielform      text not null check (spielform in ('EINZEL', 'DOPPEL', 'MIXED')),
  gesucht        integer not null default 1 check (gesucht between 1 and 3),
  datum          date,                          -- fester Termin; null = flexibel
  von            integer,                       -- Minuten ab Mitternacht
  bis            integer,
  zeit_text      text not null default '',      -- flexibel: „abends unter der Woche“
  gueltig_bis    date not null,                 -- fester Termin: das Datum; flexibel: sichtbar bis
  ort            text not null check (ort in ('HALLE', 'FREI', 'EGAL')),
  lk_von         numeric(4,1),
  lk_bis         numeric(4,1),
  nachricht      text not null default '',
  kontakt_zeigen boolean not null default false,
  status         text not null default 'OFFEN' check (status in ('OFFEN', 'VERGEBEN', 'ZURUECK')),
  created_at     timestamptz not null default now()
);
create index sp_gesuche_offen on tco.sp_gesuche (status, gueltig_bis);
select core.enable_audit('tco.sp_gesuche', 'SPIELPARTNER', 'id', '', 'created_at');

create table tco.sp_zusagen (
  id             bigserial primary key,
  gesuch_id      bigint not null references tco.sp_gesuche (id) on delete cascade,
  benutzer_id    uuid not null references core.users (id) on delete cascade,
  adrnr          text not null,
  name           text not null,
  mitglied       boolean not null,
  nachricht      text not null default '',
  kontakt_zeigen boolean not null default false,
  status         text not null default 'OFFEN' check (status in ('OFFEN', 'ANGENOMMEN', 'ABGELEHNT', 'ZURUECK')),
  created_at     timestamptz not null default now(),
  unique (gesuch_id, benutzer_id)
);
select core.enable_audit('tco.sp_zusagen', 'SPIELPARTNER', 'id', '', 'created_at');

create table tco.sp_profile (
  benutzer_id    uuid primary key references core.users (id) on delete cascade,
  adrnr          text not null,
  name           text not null,
  mitglied       boolean not null,
  aktiv          boolean not null default false,  -- nur wer das einschaltet, erscheint in der Spielerliste
  zeiten         text not null default '',        -- Wochenzeiten „2A,6V“ (Wochentag 1–7 + V/N/A)
  einzel         boolean not null default true,
  doppel         boolean not null default true,
  halle          boolean not null default true,
  frei           boolean not null default true,
  updated_at     timestamptz not null default now()
);
select core.enable_audit('tco.sp_profile', 'SPIELPARTNER', 'benutzer_id', '', 'updated_at');

create table tco.sp_anfragen (
  id            bigserial primary key,
  von_benutzer  uuid not null references core.users (id) on delete cascade,
  an_benutzer   uuid not null references core.users (id) on delete cascade,
  nachricht     text not null default '',
  created_at    timestamptz not null default now()
);
create index sp_anfragen_paar on tco.sp_anfragen (von_benutzer, an_benutzer, created_at);

-- Rechte: Mitglieder (Rolle „Mitglied“ und jede Rolle mit „Meine Daten“) und Hallennutzer (jede Rolle mit „Meine Daten“
-- für Hallennutzer) nutzen die App; wer Mitglieder pflegt, darf Gesuche entfernen.
insert into core.role_permissions (role_id, permission)
select id, 'tco.spielpartner:edit' from core.roles where id in ('MITGLIED', 'HALLENNUTZER')
union
select role_id, 'tco.spielpartner:edit' from core.role_permissions where permission in ('tco.meinedaten:edit', 'tco.meinkonto:edit')
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select role_id, 'tco.spielpartner:verwalten' from core.role_permissions where permission = 'tco.mitglieder:edit'
on conflict do nothing;
