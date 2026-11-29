-- Trainingsplan (Menü Jugend): Jahreskalender des Jugendtrainings zum Ausdrucken – an Schulferien und gesetzlichen Feiertagen
-- des Saarlands (tco.ferien) ist nie Training; wählbar das Wochenende vor Ferienbeginn bzw. nach Ferienende; Sondertermine
-- (z. B. Weihnachtsfeier) mit Datum. Je Jahr ein Plan; ohne Zeile gelten die Vorgaben des Vorjahres.
create table if not exists tco.trainingsplan (
  jahr          int primary key check (jahr between 2000 and 2100),
  sa_vor        boolean not null default false,   -- Samstag vor Ferienbeginn ohne Training
  so_vor        boolean not null default false,   -- Sonntag vor Ferienbeginn ohne Training
  sa_nach       boolean not null default false,   -- Samstag nach Ferienende ohne Training
  so_nach       boolean not null default false,   -- Sonntag nach Ferienende ohne Training
  hinweis       text,
  freigegeben   boolean not null default false,   -- für Mitglieder sichtbar
  geaendert_am  timestamptz not null default now(),
  geaendert_von text
);
select core.enable_audit('tco.trainingsplan', 'TRAININGSPLAN', 'jahr', '', 'geaendert_am');

create table if not exists tco.trainingsplan_termine (
  id            serial primary key,
  jahr          int  not null references tco.trainingsplan(jahr) on delete cascade,
  datum         date not null,
  titel         text not null,
  kein_training boolean not null default false,   -- an diesem Tag fällt das Training aus
  event_id      int references tco.kal_events(id) on delete set null,   -- aus dem Vereinskalender übernommen
  check (extract(year from datum)::int = jahr)
);
create index if not exists trainingsplan_termine_jahr_idx on tco.trainingsplan_termine (jahr, datum);
select core.enable_audit('tco.trainingsplan_termine', 'TRAININGSPLAN', 'jahr,id');

-- Rechte: ansehen und drucken darf jedes Mitglied (freigegebene Pläne); pflegen der Jugendwart – jede Rolle, die so heißt,
-- die Jugendtraining abrechnet (tco.jt:edit) oder das Schnuppertraining betreut (tco.schnupper:edit).
insert into core.role_permissions (role_id, permission)
select id, 'tco.trainingsplan:display' from core.roles where id = 'MITGLIED'
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select distinct r.id, x.p
  from core.roles r, (values ('tco.trainingsplan:display'), ('tco.trainingsplan:edit')) as x(p)
 where r.id = 'JUGENDWART' or lower(r.name) like '%jugendwart%'
    or exists (select 1 from core.role_permissions rp where rp.role_id = r.id and rp.permission in ('tco.jt:edit', 'tco.schnupper:edit'))
on conflict do nothing;
