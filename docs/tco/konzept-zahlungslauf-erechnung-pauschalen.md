# Konzept: Zahlungslauf mit Freigabe, E-Rechnungen im Eingang, Übungsleiter- und Ehrenamtspauschale

Stand 21.12.2026 – Ergebnis des Gesprächs vom 21.12.2026. **Umgesetzt am 22.12.2026:** Zahlungslauf mit Freigabe (#936),
E-Rechnungen im Eingang (#938), Gutschrift optional und Jahreserklärung (#942), Pauschale je Jahr beim Trainer (#943).
Der Abschnitt „Heute“ beschreibt den Stand vor der Umsetzung. Fachliche Regeln zu Pauschalen und
Gutschriften: [regeln-trainerverguetung.md](regeln-trainerverguetung.md).

Heute: Erstattungen laufen über *FI-Belege → Überweisung an Einreicher* (`modules/tco/server/fi/ueberweisung.ts`, je Beleg ein
QR-Code). Trainerentgelte aus der *Abrechnung Jugendtraining* überweist der Kassenwart von Hand im Online-Banking
(Bank 1 Saar, Volksbank-Online-Banking). Es gibt keine Sammelüberweisung, keine Freigabe und keinen Überblick über Jahressummen je Person.

## 1. Zahlungslauf mit Freigabe

### Ablauf

```ablauf
Portal: offene Auszahlungen sammeln (Erstattungen, Trainerentgelte, Eingangsrechnungen)
Kassenwart: Zahlungslauf zusammenstellen
Portal: Regeln prüfen – Betragsgrenze, freigabefreier Bereich, Pauschalen-Grenze
Zweites Vorstandsmitglied: freigeben (nur wo nötig)
Kassenwart: SEPA-Datei herunterladen und im Online-Banking hochladen, mit TAN bestätigen
Portal: Positionen als „überwiesen“ vormerken, Buchung beim Kontoauszug zuordnen
```

### Quellen offener Auszahlungen

| Quelle | Heute | Neu |
|---|---|---|
| Erstattungen an Einreicher | FI-Belege, Folgeaktion „Überweisung an Einreicher“ | Position im Zahlungslauf, IBAN aus dem Mitgliederstamm |
| Trainerentgelte | Abrechnung Jugendtraining | Position je Trainer und Abrechnungszeitraum; Art *Pauschale* oder *Gutschrift* (Abschnitt 3) |
| Eingangsrechnungen | Dokumenteneingang | Position mit Fälligkeit und IBAN des Lieferanten (Abschnitt 2) |

### Freigaberegeln (Entscheidungen 21.12.2026)

- **Vier-Augen-Prinzip für Menschen ist einschaltbar**, nicht Pflicht (Einstellung *Zahlungslauf → Freigabe erforderlich*).
- **Betragsgrenzen:** Ist die Freigabe eingeschaltet, laufen Positionen **bis zu einer Grenze ohne Freigabe** durch. Grenze je
  Position und optional je Zahlungslauf (Summe), einstellbar.
- **Freigabefreie Bereiche:** Je Quelle bzw. Bereich (z. B. **Jugendtraining**) einstellbar, dass keine Prüfung/Freigabe nötig ist.
- **Claude (MCP-Zugriff): Vier-Augen-Prinzip immer Pflicht** – unabhängig von Grenzen und freigabefreien Bereichen. Claude kann
  einen Zahlungslauf nur vorbereiten; freigeben und die SEPA-Datei erzeugen kann nur ein Mensch, und nicht derselbe, der den Lauf
  angestoßen hat, wenn Claude ihn angelegt hat. Das ist im Server fest verdrahtet, keine Einstellung.
- Wer freigibt, darf den Lauf nicht selbst zusammengestellt haben (bei eingeschalteter Freigabe).
- Rechte: `tco.zahlungslauf:edit` (zusammenstellen), `tco.zahlungslauf:freigeben`, `tco.zahlungslauf:display`.

### SEPA-Datei

- pain.001 (SEPA-Überweisung), Auftraggeber-Konto aus den Stammdaten; je Lauf eine Datei, Ausführungsdatum wählbar.
- Vor dem ersten Echtbetrieb: Testdatei mit einer Position über 0,01 € im Online-Banking der Bank 1 Saar hochladen
  (Upload von Sammelüberweisungen im Volksbank-Online-Banking prüfen).
- Nach dem Herunterladen ist der Lauf gesperrt; Änderungen nur durch Stornieren des Laufs (Positionen wieder offen).

### Datenmodell (Skizze)

`tco.zahlungslaeufe` (id, status: entwurf · freigabe_offen · freigegeben · exportiert · storniert, ausfuehrung_am, erstellt_von,
erstellt_ueber: portal · claude, freigegeben_von/_am, exportiert_am, summe) · `tco.zahlungslauf_positionen` (lauf, quelle, quelle_id,
empfaenger, iban, bic, betrag, verwendungszweck, freigabe_noetig, grund) · Einstellungen in `tco.einstellungen`.

## 2. E-Rechnungen im Dokumenteneingang

- Erkennen beim Eingang: XRechnung (UBL/CII als XML) und ZUGFeRD/Factur-X (PDF mit eingebettetem XML).
- Auslesen: Lieferant, USt-IdNr., Rechnungsnummer, Datum, Fälligkeit, Netto/Steuer/Brutto, IBAN, Positionen → Beleg vorbelegen.
- Reine XRechnung: lesbares PDF erzeugen (wie bei Euroflex, PDFKit) und zusammen mit dem XML in Paperless ablegen.
- Danach: offene Auszahlung im Zahlungslauf mit Fälligkeit.
- Wiederverwendung: Lese-Logik aus Euroflex (Posteingang, Rechnungsprüfung) prüfen.

## 3. Übungsleiter- und Ehrenamtspauschale, Gutschrift

- Je Person ein Merkmal **Vergütungsart**: *Übungsleiterpauschale* (§ 3 Nr. 26 EStG) · *Ehrenamtspauschale* (§ 3 Nr. 26a EStG) ·
  *Gutschrift* (selbstständig, Abrechnung durch den Verein) · *Rechnung* (selbstständig, schreibt selbst).
- **Grenzwerte als Einstellung** je Kalenderjahr (ab 2026: 3.300 € bzw. 960 €), nicht im Code.
- Das Portal zählt je Person und Kalenderjahr die ausgezahlten Beträge (Pauschalen) und **warnt im Zahlungslauf**: ab 80 % der
  Grenze Hinweis, bei Überschreitung deutliche Warnung mit dem übersteigenden Betrag.
- **Jahreserklärung** (Pauschale nicht anderweitig ausgeschöpft): im Portal abfragen, mit Zeitstempel ablegen; fehlt sie, Hinweis
  im Zahlungslauf.
- **Gutschrift optional** (Entscheidung 21.12.2026, keine Pflicht für Trainer): Ist bei einem Trainer *Gutschrift* gewählt und die
  Vereinbarung hinterlegt, erzeugt das Portal je Abrechnung ein PDF mit der Bezeichnung **„Gutschrift“**, Steuernummer bzw.
  USt-IdNr. des Trainers und Umsatzsteuer oder Kleinunternehmer-Hinweis. Die unterschriebene Vereinbarung hängt am Trainer.
- Nachvollziehbarkeit: Trainer meldet Stunden, bestätigt die Abrechnung im Portal (Zeitstempel); die Abrechnung ist der Beleg.

## 4. Offene Fragen

| # | Frage |
|---|---|
| Z1 | Höhe der Betragsgrenzen (je Position / je Lauf)? |
| Z2 | Welche Bereiche außer Jugendtraining sollen freigabefrei sein? |
| Z3 | Upload von Sammelüberweisungen (pain.001) bei der Bank 1 Saar – Kassenwart testet mit einer Testdatei. |
| Z4 | Steuerberater: Einordnung der Trainer (siehe Regeln, Abschnitt „Unsere Fälle“). |
