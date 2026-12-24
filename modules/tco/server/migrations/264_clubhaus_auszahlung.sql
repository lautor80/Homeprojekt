-- Clubhaus (Torsten, 24.12.2026): Kartenzahlungen zählen erst mit der Auszahlung von SumUp, im Monat der gebuchten Sammelgutschrift.
-- Der Stichtag „ab diesem Monat nach Zahlungstag“ aus Migration 263 entfällt. Er galt frühestens ab 01/2027.
alter table tco.verein drop column if exists ch_zahlungstag_ab;
