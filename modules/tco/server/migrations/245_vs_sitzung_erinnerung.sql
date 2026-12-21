-- Erinnerung vor der Vorstandssitzung (Job tco.vorstand.sitzung, vorstand/sitzung-erinnerung.ts): zwei Tage vorher Push und E-Mail
-- an jedes Vorstandsmitglied – Protokolle signieren, Themen eintragen. Je Person und Sitzungstermin eine Zeile, damit niemand doppelt
-- erinnert wird; wird die Sitzung verschoben (anderes Datum), erinnert der Job zum neuen Termin noch einmal.
--  push        an mindestens einen Portal-Benutzer des Mitglieds gesendet
--  email       Adresse, an die die E-Mail ging (null = keine E-Mail)
--  protokolle  Anzahl der Protokolle, um deren Signatur gebeten wurde
create table if not exists tco.vs_sitzung_erinnerung (
  sitzung_id int  not null references tco.vs_sitzungen(id) on delete cascade,
  adrnr      text not null,
  datum      date not null,
  am         timestamptz not null default now(),
  push       boolean not null default false,
  email      text,
  protokolle int not null default 0,
  primary key (sitzung_id, adrnr, datum)
);
