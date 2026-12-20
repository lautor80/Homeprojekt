-- Abo-Saison: Übernahme der Vorjahres-Abos abschließen (ohne E-Mail, ohne Buchung/Storno) und wieder zurücknehmen.
-- abgeschlossene Einträge stehen auf UEBERNOMMEN; status_vorher merkt den Stand für „Abschluss zurücknehmen“.
alter table tco.abo_saison add column if not exists uebernahme_abgeschlossen timestamptz;
alter table tco.abo_wunsch add column if not exists status_vorher text;
