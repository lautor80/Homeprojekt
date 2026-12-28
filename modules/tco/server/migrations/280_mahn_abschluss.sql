-- Mahnwesen: „Bitte zum Jahresabschluss“ (Torsten, 28.12.2026) – freundliche E-Mail an alle Personen mit offenen Rechnungen.
-- Sie läuft als eigener Lauf (art = 'ABSCHLUSS') in denselben Tabellen, damit Läufe, Ergebnis je Posten, Mahnhistorie und der Schutz
-- gegen Doppelläufe mitgelten. Ihre Posten tragen Stufe 0: Sie zählen nie als Mahnstufe und dürfen sich wiederholen.
alter table tco.mahn_lauf drop constraint if exists mahn_lauf_art_check;
alter table tco.mahn_lauf add constraint mahn_lauf_art_check check (art in ('AUTO', 'MANUELL', 'ABSCHLUSS'));
alter table tco.mahn_posten drop constraint if exists mahn_posten_stufe_check;
alter table tco.mahn_posten add constraint mahn_posten_stufe_check check (stufe between 0 and 4);
drop index if exists tco.mahn_posten_einmal;
create unique index mahn_posten_einmal on tco.mahn_posten (art, nr, stufe) where status in ('VORSCHLAG', 'GESENDET') and stufe > 0;
