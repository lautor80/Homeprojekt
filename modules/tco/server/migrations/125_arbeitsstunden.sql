-- Pflicht-Arbeitsstunden der Mitglieder (Mitglieder → Arbeitsstunden; Mein Bereich → Meine Arbeitsstunden).
-- Je Jahr: Soll-Stunden, Betrag je nicht geleisteter Stunde, Altersgrenzen. Die Liste der Fehlstunden-Beträge ist eine reine
-- Auswertung – es entsteht KEINE Sollstellung und KEIN FI-Beleg. Projektstunden (tco.hh_projekt_zeit) bleiben, wo sie sind;
-- bestätigte werden nur angerechnet (abschaltbar je Jahr).

-- Einstellungen je Jahr. Ohne Zeile gelten die Werte des letzten gepflegten Vorjahres, sonst die Vorgabe
-- (Soll 0 = keine Pflicht, 18–65 Jahre, Projektzeiten angerechnet).
create table tco.as_jahre (
  jahr          integer primary key check (jahr between 2000 and 2200),
  soll          numeric(6,2) not null default 0 check (soll >= 0 and soll <= 1000),      -- Stunden je Mitglied und volles Jahr
  betrag        numeric(8,2) not null default 0 check (betrag >= 0),                     -- je nicht geleisteter Stunde
  alter_von     integer not null default 18 check (alter_von between 0 and 120),         -- Alter, das im Jahr erreicht wird
  alter_bis     integer not null default 65 check (alter_bis between 0 and 120),
  projektzeiten boolean not null default true,                                           -- bestätigte Projektstunden anrechnen
  updated_at    timestamptz not null default now(),
  check (alter_von <= alter_bis)
);
select core.enable_audit('tco.as_jahre', 'AS_CFG', 'jahr', '', 'updated_at');

-- Befreiung je Mitglied und Jahr. Der Grund ist freier Text (z. B. „Vorstand“, „Ehrenmitglied“, „gesundheitlich“) –
-- Einzelheiten zur Gesundheit werden nicht verlangt und gehören nicht hierher.
create table tco.as_befreiungen (
  jahr        integer not null check (jahr between 2000 and 2200),
  adrnr       text not null,
  grund       text not null check (trim(grund) <> ''),
  erfasst_von text,
  erfasst_am  timestamptz not null default now(),
  primary key (jahr, adrnr)
);
select core.enable_audit('tco.as_befreiungen', 'ARBEITSSTUNDEN', 'adrnr', '', 'erfasst_am');

-- Geleistete Stunden. quelle MITGLIED = selbst gemeldet (GEMELDET → BESTAETIGT oder ABGELEHNT mit Begründung),
-- VERWALTUNG = von der Verwaltung erfasst (gleich bestätigt). Es zählen nur bestätigte Stunden, im Jahr ihres Datums.
create table tco.as_stunden (
  id              bigserial primary key,
  adrnr           text not null,
  datum           date not null,
  stunden         numeric(5,2) not null check (stunden > 0 and stunden <= 24),
  taetigkeit      text not null default '',
  event_id        integer references tco.kal_events (id) on delete set null,             -- Veranstaltung vom Typ ARBEITSEINSATZ
  quelle          text not null default 'MITGLIED' check (quelle in ('MITGLIED', 'VERWALTUNG')),
  status          text not null default 'GEMELDET' check (status in ('GEMELDET', 'BESTAETIGT', 'ABGELEHNT')),
  grund           text,                                                                  -- Begründung der Ablehnung
  erfasst_von     text,
  erfasst_am      timestamptz not null default now(),
  entschieden_von text,
  entschieden_am  timestamptz
);
create index as_stunden_adrnr on tco.as_stunden (adrnr, datum);
create index as_stunden_status on tco.as_stunden (status, datum);
select core.enable_audit('tco.as_stunden', 'ARBEITSSTUNDEN', 'adrnr', '', 'erfasst_am,entschieden_am');

-- Rechte: eigene Stunden melden – Rolle „Mitglied“ und jede Rolle mit „Meine Daten“ (Mitglied);
-- ansehen bzw. pflegen – wer Mitglieder ansieht bzw. pflegt (Vorstand, Verwaltung). Der Verein kann das in der Rollenpflege ändern.
insert into core.role_permissions (role_id, permission)
select id, 'tco.arbeitsstunden:melden' from core.roles where id = 'MITGLIED'
union
select role_id, 'tco.arbeitsstunden:melden' from core.role_permissions where permission = 'tco.meinedaten:edit'
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'tco.arbeitsstunden:display' from core.role_permissions where permission in ('tco.mitglieder:display', 'tco.mitglieder:edit')
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'tco.arbeitsstunden:edit' from core.role_permissions where permission = 'tco.mitglieder:edit'
on conflict do nothing;
