-- Einmalkunden in der Hallenabrechnung: Verein bzw. Firma als eigene Anschriftszeile (z. B. „VTC 1892 Reichenbach e.V.“,
-- Ansprechpartner „Sascha Ruppert“). Die Firma steht auf der Rechnung als erste Zeile unter „RECHNUNG AN“ und ist
-- Paperless-Korrespondent. Erfassung im Dialog „Rechnung ohne Buchung“ (Neuer Kunde) und über „Anschrift bearbeiten“
-- auf der Person (nur Kunden, die im Portal angelegt wurden). Fachlich: modules/tco/server/halle/sammel.ts, pdf.ts.
alter table tco.kunden add column if not exists firma text;
