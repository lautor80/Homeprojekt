-- App „Rückmeldungen“ (Sport, 20.12.2026, Torsten): wer kommt zu Events und Medenspielen – Auswertung für Mannschaftsführer,
-- Sportwart, Jugendwart und Vorstand, Erinnern (Knopf und automatisch), Ersatz anfragen, Antwort „Als Ersatz“.

-- neue Antwort „Als Ersatz“: nur wenn die Mannschaft jemanden braucht (zählt nicht als Zusage)
alter table tco.kal_anmeldungen drop constraint if exists kal_anmeldungen_status_check;
alter table tco.kal_anmeldungen add constraint kal_anmeldungen_status_check check (status in ('ZUSAGE', 'ABSAGE', 'VIELLEICHT', 'WARTELISTE', 'ERSATZ'));

-- Ziel Teilnehmer (z. B. 15 Helfer beim Arbeitseinsatz) – anders als „max. Teilnehmer“ keine Grenze, nur der Maßstab der Auswertung
alter table tco.kal_events add column if not exists ziel_teilnehmer int check (ziel_teilnehmer is null or ziel_teilnehmer > 0);

-- Ersatz angefragt: die Person sieht den Termin und darf sich zurückmelden, auch wenn sie nicht in der Gruppe ist
create table if not exists tco.kal_ersatz (
  event_id      int  not null references tco.kal_events(id) on delete cascade,
  adrnr         text not null,
  angefragt_am  timestamptz not null default now(),
  angefragt_von text,
  primary key (event_id, adrnr)
);
select core.enable_audit('tco.kal_ersatz', 'KAL_ERSATZ', 'event_id,adrnr', '', 'angefragt_am');

-- Erinnerungen (Knopf oder automatisch) je Termin – für „zuletzt erinnert“ und damit der Job nur einmal erinnert
create table if not exists tco.kal_erinnerungen (
  id          serial primary key,
  event_id    int  not null references tco.kal_events(id) on delete cascade,
  automatisch boolean not null default false,
  personen    int  not null default 0,
  mails       int  not null default 0,
  am          timestamptz not null default now(),
  von         text
);
create index if not exists kal_erinnerungen_event_idx on tco.kal_erinnerungen (event_id, am desc);

-- Einstellung der automatischen Erinnerung (eine Zeile)
create table if not exists tco.kal_rm_cfg (
  id          int primary key default 1 check (id = 1),
  auto        boolean not null default false,
  tage        int not null default 3 check (tage between 1 and 30),
  nur_gruppen boolean not null default true
);
insert into tco.kal_rm_cfg (id) values (1) on conflict do nothing;
select core.enable_audit('tco.kal_rm_cfg', 'KAL_RM_CFG', 'id');

-- Rechte: App öffnen (Mannschaftsführer sehen damit ihre eigenen Mannschaften), alle Mannschaften (Sport- und Jugendwart),
-- Jugend (Jugendwart), alles (Vorstand). Vorstand nur bei genauem Namen, sonst träfe es z. B. „Helfer (Vorstandsaufgaben)“.
insert into core.role_permissions (role_id, permission)
select distinct r.id, x.p
  from core.roles r, (values ('tco.rueckmeldungen:display')) as x(p)
 where r.id in ('MANNSCHAFTSFUEHRER', 'SPORTWART', 'JUGENDWART', 'VORSTAND')
    or lower(r.name) similar to '%(sportwart|jugendwart)%' or lower(trim(r.name)) = 'vorstand'
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select distinct r.id, 'tco.rueckmeldungen:mannschaften' from core.roles r
 where r.id in ('SPORTWART', 'JUGENDWART', 'VORSTAND') or lower(r.name) similar to '%(sportwart|jugendwart)%' or lower(trim(r.name)) = 'vorstand'
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select distinct r.id, 'tco.rueckmeldungen:jugend' from core.roles r
 where r.id in ('JUGENDWART', 'VORSTAND') or lower(r.name) like '%jugendwart%' or lower(trim(r.name)) = 'vorstand'
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select distinct r.id, 'tco.rueckmeldungen:alle' from core.roles r
 where r.id = 'VORSTAND' or lower(trim(r.name)) = 'vorstand'
on conflict do nothing;
