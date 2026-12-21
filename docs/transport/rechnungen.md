# Rechnungen

Einzel- und Sammelrechnungen mit lückenlosen Nummern (Start je Jahr in den Stammdaten), PDF mit EPC-GiroCode, XRechnung 3.0 (UBL)

**Inhalt je Auftragsart** (2026-12-15): Holzträgeraufträge zeigen die Holzträger einzeln mit Stückpreis und – bei abweichendem
Rechnungsempfänger – den belieferten Markt mit Anschrift und GLN; die GLN des Rechnungsempfängers steht in der Anschrift.
Details: [rechnung-markt-gln-holztraeger-einzeln.md](rechnung-markt-gln-holztraeger-einzeln.md).

**Sammelrechnung mit verschiedenen Rechnungsempfängern** (2026-12-21): keine Sperre, sondern eine Warnung beim Erstellen.
`POST /rechnungen/sammel-pruefen` (`{ auftraege }`) liefert für die offenen Aufträge je Empfänger (`coalesce(rechnungsempfaenger, kunde)`)
die Aufträge, `verschieden` und den Warntext; auf der Rechnung steht der Empfänger des Auftrags mit der kleinsten Nummer. Die Auftragsliste
zeigt bei `verschieden` die Rückfrage *Trotzdem erstellen* / *Abbrechen*. `POST /rechnungen` mit `sammel: true` lehnt verschiedene
Empfänger ohne `empfaengerBestaetigt: true` ab (400 mit Warntext); mit Bestätigung steht „Warnung bestätigt: verschiedene
Rechnungsempfänger in der Sammelrechnung“ im Änderungsbeleg. Logik: `modules/transport/server/sammelrechnung-empfaenger.ts`,
Test: `server/test/transport_sammelrechnung_empfaenger.test.ts`. Konzept: [konzept-rechnungen-festschreiben.md](konzept-rechnungen-festschreiben.md), Abschnitt 6.
