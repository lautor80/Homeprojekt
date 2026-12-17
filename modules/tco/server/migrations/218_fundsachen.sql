-- App „Fundsachen“ (Issue #808, 17.12.2026): Funde melden (Foto, Fundort, Ablageort), Fundliste für Mitglieder mit „Gehört mir“,
-- Rückgabe bzw. Übergabe (Wertsachen und Sachen bei einer Person nur über einen Verantwortlichen), Aufbewahrungsfrist mit
-- Abschluss (spenden, entsorgen, Vereinsbestand). Verwalten: Clubwirt, Trainer, Vorstand (Rollenmatrix).
create table if not exists tco.fund_ablageort (
  id    serial primary key,
  name  text not null,
  sort  int  not null default 0,
  aktiv boolean not null default true
);
create unique index if not exists fund_ablageort_name_uq on tco.fund_ablageort (lower(name));
insert into tco.fund_ablageort (name, sort) values ('Fundkiste Clubhaus', 1), ('Schrank Halle', 2), ('Theke', 3) on conflict do nothing;
select core.enable_audit('tco.fund_ablageort', 'FUND_ABLAGEORT', 'id');

create table if not exists tco.fund (
  id              serial primary key,
  nummer          text not null unique,                    -- F-2026-001
  beschreibung    text not null,
  fundort         text not null,
  fund_datum      date not null,
  wertsache       boolean not null default false,
  ablage_id       int  references tco.fund_ablageort (id),
  ablage_person   text,                                   -- „bei Person …“ statt eines festen Ablageorts
  status          text not null default 'OFFEN' check (status in ('OFFEN', 'ANGEFRAGT', 'BESTAETIGT', 'ZURUECK', 'GESPENDET', 'ENTSORGT', 'BESTAND')),
  gemeldet_von    text not null,
  gemeldet_id     uuid,
  gemeldet_am     timestamptz not null default now(),
  bearbeiter_id   uuid,                                   -- „Fall übernehmen“
  bearbeiter_name text,
  anspruch_id     uuid,                                   -- „Gehört mir“: Benutzer
  anspruch_name   text,
  anspruch_am     timestamptz,
  bestaetigt_am   timestamptz,
  abschluss_am    timestamptz,
  abschluss_von   text,
  empfaenger      text,                                   -- bei Rückgabe: wer es bekommen hat
  notiz           text,
  frist_erinnert  boolean not null default false,
  check (ablage_id is not null or nullif(trim(ablage_person), '') is not null)
);
select core.enable_audit('tco.fund', 'FUND', 'id');

create table if not exists tco.fund_foto (
  id      serial primary key,
  fund_id int  not null references tco.fund (id) on delete cascade,
  name    text not null,
  mime    text not null,
  daten   bytea not null,
  groesse int  not null
);

create table if not exists tco.fund_verlauf (
  id      serial primary key,
  fund_id int  not null references tco.fund (id) on delete cascade,
  am      timestamptz not null default now(),
  von     text not null,
  aktion  text not null,
  text    text not null
);

create table if not exists tco.fund_cfg (
  id               int primary key default 1 check (id = 1),
  frist_tage       int not null default 60 check (frist_tage between 7 and 365),
  foto_frist_tage  int not null default 90 check (foto_frist_tage between 0 and 730)   -- Fotos abgeschlossener Funde danach löschen
);
insert into tco.fund_cfg (id) values (1) on conflict do nothing;
select core.enable_audit('tco.fund_cfg', 'FUND_CFG', 'id');

-- Rechte: melden und die Fundliste wie „Schaden melden“; verwalten Clubwirt, Trainer und Vorstand (Rollen nach Name)
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'tco.fundsachen:melden' from core.role_permissions where permission = 'tco.schaden:melden'
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select r.id, p from core.roles r, unnest(array['tco.fundsachen:melden', 'tco.fundsachen:edit']) as p
 where lower(trim(r.name)) similar to '(clubwirt|trainer|vorstand)%'
on conflict do nothing;
