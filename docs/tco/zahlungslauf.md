# Zahlungslauf mit Freigabe (Finanzen → Zahlungslauf)

Stand 22.12.2026 – Umsetzung der Stufe 1 aus dem Konzept *Zahlungslauf, E-Rechnungen, Pauschalen* (Gespräch vom 21.12.2026).
Anwenderhandbuch: `modules/tco/anwenderhandbuch/zahlungslauf.md`. Regeln zu Pauschalen und Gutschriften stehen im Konzept (PR 923, `docs/tco/regeln-trainerverguetung.md`).

## Was gebaut ist

| Teil | Datei |
|---|---|
| Datenmodell | `modules/tco/server/migrations/246_zahlungslauf.sql` – `tco.zahlungslauf_cfg`, `tco.zahlungslaeufe`, `tco.zahlungslauf_positionen`, Spalte `tco.mitgliedera.verguetungsart` |
| Logik | `modules/tco/server/zahlungslauf/logik.ts` – offene Auszahlungen, Freigaberegeln, Jahressummen der Pauschalen, Statuswechsel |
| Routen | `modules/tco/server/zahlungslauf/routes.ts` – `/api/m/tco/zahlungslauf/…` |
| SEPA-Datei | `server/src/lib/sepa.ts` → `pain001()` (pain.001.001.09 nach DFÜ-Abkommen, eine Sammelbuchung je Lauf) |
| Oberfläche | `modules/tco/web/zahlungslauf/Zahlungslauf.tsx` – App und Einstellungskapitel *Finanzen → Zahlungslauf* |
| Trainerpflege | Spalte **Vergütungsart (Zahlungslauf)** in *Abrechnung Jugendtraining → Trainer* |
| Test | `server/test/tco_zahlungslauf.test.ts` |

## Quellen offener Auszahlungen

- **JT** (Jugendtraining): `tco.jt_doku` mit `freigegeben_am`, `doc_id` (abgelegt) und `betrag > bezahlt_betrag`; offen ist die Differenz. Referenz `adrnr|JJJJMM`.
- **BELEG** (Erstattung an Einreicher): dieselbe Liste wie *FI-Belege → Überweisungen* (`fi/ueberweisung.ts`), Empfänger und IBAN über
  `ueberweisungZahlung()`. Referenz = Paperless-Dokument. Ohne Paperless bleibt die Quelle leer, ein Fehler beim Lesen erscheint als Hinweis.
- **RECHNUNG** (E-Rechnung): `tco.erechnungen` mit Status `OFFEN`, keine Gutschrift. Empfänger (Kontoinhaber, sonst Lieferant), IBAN, BIC,
  Betrag (`zahlbetrag`) und Verwendungszweck stammen aus der Rechnung. Ohne IBAN, mit Fremdwährung oder ohne Betrag nicht auswählbar
  (Hinweis). Nach „ausgeführt“ → `BEZAHLT` mit Grund „Zahlungslauf n“. Referenz = `erechnungen.id`. Siehe unten *E-Rechnungen*.
- **VEREIN** (Zahlung durch Verein): Lieferantenrechnungen in Paperless mit dieser Folgeaktion und Überweisungen ohne Beleg. Nur geprüfte
  Zeilen sind auswählbar. Referenz = Paperless-Dokument, negativ = ohne Beleg. Siehe unten *Zahlung durch Verein*.
- **FREI**: freie Position mit Empfänger, IBAN, Betrag, Zweck. Nur noch über die API; die Oberfläche nutzt „Neue Überweisung“ (VEREIN).

Beim Anlegen liest der Server die Quellen frisch: Betrag, IBAN und Name kommen nie vom Aufrufer. Eine Referenz steht höchstens in einem
nicht stornierten Lauf.

## Freigaberegeln

| Fall | Freigabe |
|---|---|
| Vier-Augen-Prinzip aus (Standard) | nie |
| eingeschaltet, Position aus freigabefreiem Bereich (`freigabefrei`, z. B. `JT`) | nein |
| eingeschaltet, Position ≤ `grenze_position` | nein |
| eingeschaltet, Laufsumme > `grenze_lauf` (mit mindestens einer nicht freigabefreien Position) | ja |
| **angelegt über einen API-Schlüssel (Claude/MCP)** | **immer**, fest im Server (`freigabePruefen(…, ueberClaude)`) |

- Freigeben (`tco.zahlungslauf:freigeben`) nur, wer den Lauf nicht angelegt hat (`erstellt_von_id`).
- Freigeben, Datei erzeugen/herunterladen und „ausgeführt“ nie über einen API-Schlüssel (`req.user.apiKey` → 403).
- Datei nur mit `tco.bankdaten:display` (enthält alle IBANs im Klartext).
- **An Bank senden** (seit 22.12.2026): Status `EXPORTIERT` → Sammelüberweisung per FinTS mit Empfängerüberprüfung, Recht `tco.fi:bank_senden`, nie per API-Schlüssel, nur einmal je Lauf; der Status bleibt `EXPORTIERT` bis „ausgeführt“. Siehe `docs/tco/bankabruf.md`.

## Ablauf und Status

`FREIGABE_OFFEN` → (Freigabe) → `FREIGEGEBEN` → (Datei) → `EXPORTIERT` → (ausgeführt) → `AUSGEFUEHRT`; `STORNIERT` bis vor `AUSGEFUEHRT`.

Beim Kennzeichnen „ausgeführt“ je Position:
- VEREIN: Paperless-Status *gezahlt*, `tco.vereinsrechnungen` → `BEZAHLT`, Arbeitsvorrat erledigt.
- JT: `jtNachweisAblegen(req, adrnr, monat, ausfuehrung)` – Zeitnachweis neu erzeugen und mit Zahldatum in Paperless ablegen (dieselbe Funktion wie *Als bezahlt kennzeichnen*).
- BELEG: `ueberweisungBestaetigen()` – Paperless-Status *gezahlt*, Arbeitsvorrat erledigt.
- Scheitert eine Quelle, bleibt der Lauf ausgeführt; die Antwort nennt die Position zur Nacharbeit.

## Pauschalen

Je Person mit Vergütungsart `UL`/`EA`: bezahlte Trainerentgelte im Kalenderjahr (Zahldatum) + Positionen offener Läufe (Ausführungstag im Jahr).
Hinweis ab `warnung_prozent` der Jahresgrenze, Warnung darüber mit dem übersteigenden Betrag (`pauschalenHinweis`). Der Hinweis wird an
der Position gespeichert. Grenzen als Einstellung (Standard 3.300 € / 960 €).

Dieselben Jahressummen (`jahressummen`) liefert `GET /api/m/tco/jt/entgelte` als `pauschalen { jahr, warnung_prozent, je[] }` für alle
Trainer mit `UL`/`EA` – angezeigt in der Abrechnung Jugendtraining → Reiter **Trainer**, Spalte „Pauschale Jahr“ (Balken, Tooltip mit
bezahlt / im Lauf / frei). Entscheidung Torsten 22.12.2026: keine eigene Pauschalen-App, der Stand gehört zu den Trainerdaten.

### Jahreserklärung (Migration 248)

`tco.pauschale_erklaerung` (PK `adrnr, jahr`): `art` UL/EA, `weg` `SELBST` (Trainer bestätigt in „Meine Trainingszeiten“,
`POST /jt/meine/erklaerung`, Trainer nur aus dem angemeldeten Benutzer) oder `PAPIER` (Kassenwart, `POST /jt/trainer/erklaerung`,
Recht `tco.jt:entgelte`; `vorliegend: false` löscht). Gespeichert werden Zeitpunkt, wer erfasst hat und der **genaue Text**
(`erklaerungText`, Grenze aus der Zahlungslauf-Einstellung). Fehlt sie für das Jahr des Monats, trägt `offeneTrainerentgelte`
einen Hinweis ein – kein Hindernis. Audit `MITGLIED`, Datenauskunft „Jahreserklärung …“.

## Gutschrift für Trainer (optional, Migration 248)

Torsten 21.12.2026: Gutschrift muss optional bleiben, keine Pflicht für die Trainer. Umsetzung:

- `tco.mitgliedera.ust_id`, `ust_satz` (null/0 = Kleinunternehmer § 19 UStG), `gutschrift_vereinbart_am`; Pflege `PUT /jt/trainer/gutschrift`
  (Dialog „Gutschrift-Daten“ im Reiter Trainer).
- Nur bei Vergütungsart `GUTSCHRIFT` **und** Vereinbarungsdatum wird der Zeitnachweis (`jt/nachweis.ts`, `Kopf.gutschrift`) als
  **Gutschrift** gedruckt: Titel, Anschriften Verein/Trainer, USt-IdNr. bzw. Steuernummer, Leistungszeitraum, Netto/USt/Brutto bzw.
  Kleinunternehmer-Hinweis, Bezug auf die Vereinbarung und Hinweis auf § 14 Abs. 2 Satz 3 UStG (Widerspruch).
- **Annahme:** Der Stundensatz ist der Bruttobetrag; die USt wird herausgerechnet, der Auszahlbetrag ändert sich nicht.
  Soll der Satz netto gelten, muss `nachweisPdf` und der Betrag im Zahlungslauf angepasst werden.
- Ohne Vereinbarung: Hinweis im Zahlungslauf („Gutschrift gewählt, aber keine Vereinbarung hinterlegt“).
- Die Belegnummer des Zeitnachweises (`JT_…`) dient als Gutschriftsnummer (fortlaufend und einmalig je Trainer und Monat).

## Zahlung durch Verein und „Neue Überweisung“ (31.12.2026)

Entscheidungen Torsten 31.12.2026: Rechnungen kommen nur mit Kennzeichen in den Zahlungslauf, nicht alle automatisch. Dazu ein
Überweisungsformular (von Hand, aus Paperless, Foto/Datei, QR-Code) und KI-Lesen nur auf Knopfdruck.

| Teil | Datei |
|---|---|
| Tabelle `tco.vereinsrechnungen` (Migration 287) | geprüfte Zahlungsdaten und Status; `doc_id` = Paperless, negativ aus Sequenz = ohne Beleg |
| Logik | `zahlungslauf/vereinsrechnung.ts` |
| Beleg lesen | `zahlungslauf/beleg-lesen.ts`: eingebettete E-Rechnung → GiroCode (`lib/qr-lesen.ts`, `upload/epc.ts`) → Text (`rechnung-lesen.ts`) |
| KI | `zahlungslauf/rechnung-ki.ts`, Anweisung `zahlungslauf/prompts/rechnung-lesen.md`, Modell über `RECHNUNG_KI_MODELL` (Standard `claude-sonnet-5-6`), Schlüssel `ANTHROPIC_API_KEY` |
| Routen | `zahlungslauf/ueberweisung-routes.ts` |
| Oberfläche | `web/zahlungslauf/NeueUeberweisung.tsx` |
| Test | `server/test/tco_neue_ueberweisung.test.ts` |

- **Offen** ist ein Dokument mit Folgeaktion „Zahlung durch Verein“, leerem Feld SAP und Status leer oder „Offen“. Fehlt der Auswahlwert
  in Paperless, legt das Portal ihn an (`auswahlErgaenzen`). Der Upload setzt bei beiden Zahlungs-Folgeaktionen den Status „Offen“.
- **Prüfen:** Gespeichert wird nur mit eigener Anmeldung, nie über einen API-Schlüssel. Warnungen (andere IBAN als bisher, doppelte Rechnung,
  gleiche Zahlung in 60 Tagen, Lastschrift, QR-Code und Text mit verschiedener IBAN) müssen bestätigt sein. Die Eigenkonten des Vereins
  werden nie als Empfänger vorgeschlagen.
- **Foto/Datei:** Erst nach dem Speichern geht der Beleg in die Upload-Warteschlange. Antwortet Paperless langsam, trägt der Hintergrundlauf
  die Zahlungsdaten nach (bis 10 Minuten).
- **Jetzt überweisen** = Lauf mit einer Position. `GET /laeufe/:id/girocode` liefert dafür den QR-Code; ein freigegebener Lauf mit einer
  Position darf ohne Datei auf „ausgeführt“ gehen.
- **Nach der Ausführung:** Paperless-Status „gezahlt“, Zeile `BEZAHLT`, Aufgabe im Arbeitsvorrat erledigt.
- **Datenschutz:** An die KI geht nur der Beleg, und nur nach Klick. Ohne Schlüssel gibt es den Knopf nicht. Eine IBAN mit falscher
  Prüfziffer wird verworfen und als Hinweis gemeldet.

## Offene Rechnungen (01.01.2027)

Torsten, 01.01.2027: offene Eingangsrechnungen in einer Liste führen, Lastschriften als Merkposten; die Zahlungsart zuerst aus dem Dokument.
Der Reiter ersetzt „Rechnungen“ und „E-Rechnungen“. Gebucht wird nichts (kein Verbindlichkeitenkonto im Kontenplan, EAR nach Zuflussprinzip).

| Teil | Datei |
|---|---|
| Tabellen (Migration 292) | `tco.rechnung_gelesen` = Zwischenspeicher aus Paperless, jederzeit neu aufbaubar · `tco.rechnung_zahlweg` = Entscheidung je Beleg · `tco.rechnung_absender` = gemerkte Wahl je Absender |
| Auffrischen, Liste, Entscheiden, Merkposten | `zahlungslauf/offene-rechnungen.ts` |
| Ausblick und Arbeitsvorrat (nur Datenbank) | `zahlungslauf/rechnung-stand.ts` |
| Zahlungsart und Termin im Text | `zahlungslauf/rechnung-lesen.ts` (`lastschriftImText`, `ueberweisungImText`, `terminImText`) |
| Routen | `GET /zahlungslauf/offene-rechnungen`, `GET` und `POST /zahlungslauf/offene-rechnungen/:id` in `ueberweisung-routes.ts` |
| Oberfläche | `web/zahlungslauf/OffeneRechnungen.tsx` |
| Job | `tco.rechnungen.lesen`, stündlich; die Liste frischt beim Öffnen selbst auf |
| Test | `server/test/tco_offene_rechnungen.test.ts` |

- **Startmenge:** dieselbe Abfrage wie „nicht zugeordnete Belege“ der FI-Belege (`offeneDokumente`). Ausgeblendet und gezählt: eigene
  Rechnungen (Titel beginnt mit einer Nummer aus `rgkopf`), negative Beträge, Zeitnachweise, Kontoauszüge (auch am Titel, `istKontoauszug`), „Überweisung an Einreicher“, „gezahlt“.
- **Zahlungsart:** Gutschrift/schon bezahlt → nichts; „wird abgebucht“ vor allem anderen, weil eine Überweisung dann doppelt wäre;
  E-Rechnung, QR-Code oder IBAN **mit** Bitte um Überweisung → Überweisung; sonst leer. Widerspricht die gemerkte Wahl, wird nichts vorbelegt.
- **Je Auffrischen** werden höchstens 10 neue Belege ganz gelesen (Datei, QR-Code). Neu gelesen wird, wenn sich die Textlänge ändert.
- **Termin:** Beleg → Zahltag des Vorjahres + 1 Jahr → Rechnungsdatum + 14 Tage.
- **Erledigt** wird nicht gespeichert, sondern aus `fipapermap` abgeleitet. Wird die Zuordnung gelöst, ist die Rechnung wieder offen.
- **Beleg mit Buchung:** Entscheiden bleibt möglich (Torsten, 01.01.2027), nur *Überweisung* ist gesperrt, weil sie doppelt wäre.
- **Bank 1 Saar:** Migration 293 merkt „nichts zu zahlen“ für diesen Absender.
- **Ausgeblieben:** Bankumsätze bis 7 Tage nach dem Termin gebucht und keine Zuordnung, spätestens 30 Tage nach dem Termin.
- **Bankimport:** Betrag gleich und Termin −30/+45 Tage; bei mehreren entscheidet der Name. Abweichender Betrag nur mit passendem Namen und
  höchstens 50 % Unterschied, dann mit Hinweis.
- **Doppelt zahlen verhindert:** Wird ein Beleg mit erkannter E-Rechnung als Überweisung geprüft, steht die E-Rechnung auf `IGNORIERT`.
- **Entscheiden** kann nur ein Mensch mit eigener Anmeldung, nie ein API-Schlüssel.

## E-Rechnungen im Dokumenteneingang

- Lesen: `server/src/lib/erechnung.ts`, ohne XML-Bibliothek und unabhängig von Namensraum-Präfixen. Formate: UN/CEFACT **CII**
  (XRechnung CII, ZUGFeRD 2.x/Factur-X) und OASIS **UBL** (Invoice, CreditNote). ZUGFeRD: eingebettete Dateien aus dem PDF-Namensbaum
  `EmbeddedFiles` (pdf-lib); erkannt werden `factur-x.xml`, `zugferd-invoice.xml`, `xrechnung.xml` und jede andere XML mit Rechnungsinhalt.
  Gelesen werden Nummer, Art (380/381), Datum, Fälligkeit, Lieferant (Name, USt-IdNr., Steuernummer, Anschrift), Beträge (netto, Steuer,
  brutto, zu zahlen), Bankverbindung (IBAN, BIC, Kontoinhaber), Verwendungszweck, Leitweg-ID/Käuferreferenz, Bestellnummer, Positionen.
  Eine Prüfung gegen das XRechnung-Schema (KoSIT-Validator) findet **nicht** statt.
- Dokumenteneingang (`eingang/verarbeitung.ts`, `eRechnungAnhang`): je Anhang. Reine XML → lesbares PDF (pdfkit, `eRechnungPdf`) mit der XML
  als eingebetteter Datei (`AFRelationship Source`); der Anhang heißt dann `<name>.pdf`. Der Dokumenttext beginnt mit einer Zusammenfassung
  (`eRechnungText`). Neues Bedingungsfeld `erechnung` (ja/nein), Platzhalter `rechnung.nummer|datum|faellig|lieferant|betrag|iban|art|format`.
- Vormerken: `tco.erechnungen` (Migration 247), XML und gelesene Daten bleiben dort auch nach dem Abschluss des Vorgangs (der Eingang löscht
  Inhalte nach der Ablage). Dubletten: eindeutiger Index auf Lieferant (klein), Nummer, Datum → dieselbe Rechnung nur einmal.
- Routen: `GET /zahlungslauf/erechnungen`, `GET /zahlungslauf/erechnungen/:id/xml`, `POST /zahlungslauf/erechnungen/:id/status`
  (`OFFEN | BEZAHLT | IGNORIERT`, Grund Pflicht außer bei `OFFEN`; über einen Lauf bezahlte Rechnungen lassen sich nicht wieder öffnen).
- Bankdaten der Lieferanten sind Firmendaten und nicht durch „Bankdaten im Klartext“ geschützt; in der Liste offener Auszahlungen
  wird die IBAN wie alle anderen ohne dieses Recht maskiert.

## Rechte

`tco.zahlungslauf:display` · `:edit` (zusammenstellen, Datei, ausgeführt, Storno) · `:freigeben` · `:admin` (Einstellungen).

## Noch nicht gebaut (nächste Stufen)

- Prüfung der E-Rechnung gegen das XRechnung-Schema; Buchungsvorschlag in den FI-Belegen aus der E-Rechnung.
- Abgleich der Sammelbuchung im Bankimport (heute: Positionen einzeln wie bisher).
- Schreibende MCP-Werkzeuge (Claude legt Läufe an) – mit OAuth und Rechten je Funktion.
