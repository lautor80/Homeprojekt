-- Vereinskalender: Warteliste, Teilnahmegebühr und Helferplan.

-- Warteliste: Wer sich bei ausgebuchter Veranstaltung anmeldet, steht auf der Warteliste und rückt in der Reihenfolge
-- der Anmeldung nach, sobald Plätze frei werden (Absage, Löschen, weniger Begleitpersonen, mehr Plätze).
alter table tco.kal_anmeldungen drop constraint if exists kal_anmeldungen_status_check;
alter table tco.kal_anmeldungen add constraint kal_anmeldungen_status_check check (status in ('ZUSAGE', 'ABSAGE', 'VIELLEICHT', 'WARTELISTE'));
alter table tco.kal_anmeldungen add column if not exists wartet_seit timestamptz;

-- Teilnahmegebühr je Person (Begleitpersonen zählen mit) und das Erlöskonto dafür. Gestellt wird sie als sonstige Forderung
-- (tco.soll_forderungen, Quelle VERANSTALTUNG, Bezug = Nummer der Veranstaltung) – eingezogen mit der Sollstellung.
alter table tco.kal_events
  add column if not exists gebuehr       numeric(8,2) check (gebuehr is null or (gebuehr > 0 and gebuehr <= 10000)),
  add column if not exists gebuehr_konto text;
alter table tco.soll_forderungen drop constraint if exists soll_forderungen_quelle_check;
alter table tco.soll_forderungen add constraint soll_forderungen_quelle_check check (quelle in ('ARBEITSSTUNDEN', 'VERANSTALTUNG'));

-- Helferplan: Aufgaben bzw. Schichten einer Veranstaltung mit der Zahl der gesuchten Helfer; Mitglieder tragen sich selbst ein.
create table tco.kal_helfer_aufgaben (
  id         serial primary key,
  event_id   int not null references tco.kal_events (id) on delete cascade,
  titel      text not null check (trim(titel) <> ''),
  zeit       text,                                                          -- freier Text, z. B. „14–16 Uhr“
  anzahl     int not null default 1 check (anzahl between 1 and 200),
  sortierung int not null default 0
);
create index kal_helfer_aufgaben_event on tco.kal_helfer_aufgaben (event_id, sortierung, id);
select core.enable_audit('tco.kal_helfer_aufgaben', 'KAL_EVENT', 'event_id');

create table tco.kal_helfer (
  aufgabe_id      int not null references tco.kal_helfer_aufgaben (id) on delete cascade,
  adrnr           text not null,
  eingetragen_am  timestamptz not null default now(),
  eingetragen_von text,
  primary key (aufgabe_id, adrnr)
);
create index kal_helfer_adrnr on tco.kal_helfer (adrnr);
