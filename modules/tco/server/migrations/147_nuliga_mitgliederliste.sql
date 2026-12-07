-- Spielerdaten und nuLiga-Austritte zusammengeführt: die zuletzt übernommene nuLiga-Mitgliederliste („Download Mitgliederdaten“)
-- wird als Stand gespeichert. Spielerdaten übernimmt daraus wie bisher ID-Nr. und LK (nur ausgewählte Treffer); die Austritte
-- sehen daran, ob ein ausgetretenes Mitglied überhaupt noch in nuLiga steht, und ergänzen eine fehlende ID-Nr.
-- Die Liste wird bei jeder Übernahme vollständig ersetzt (eine Liste, ein Stand).
create table if not exists tco.nuliga_mitgliederliste (
  zeile        int primary key,
  nachname     text not null,
  vorname      text not null default '',
  geburtsdatum date,
  id_nr        text,
  lk           numeric(3,1)
);

create table if not exists tco.nuliga_mitgliederliste_stand (
  id      int primary key default 1 check (id = 1),
  stand   date not null,
  datei   text,
  von     text,
  anzahl  int not null default 0
);
