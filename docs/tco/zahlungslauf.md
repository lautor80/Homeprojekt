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
- **FREI**: freie Position mit Empfänger, IBAN, Betrag, Zweck.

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

## Ablauf und Status

`FREIGABE_OFFEN` → (Freigabe) → `FREIGEGEBEN` → (Datei) → `EXPORTIERT` → (ausgeführt) → `AUSGEFUEHRT`; `STORNIERT` bis vor `AUSGEFUEHRT`.

Beim Kennzeichnen „ausgeführt“ je Position:
- JT: `jtNachweisAblegen(req, adrnr, monat, ausfuehrung)` – Zeitnachweis neu erzeugen und mit Zahldatum in Paperless ablegen (dieselbe Funktion wie *Als bezahlt kennzeichnen*).
- BELEG: `ueberweisungBestaetigen()` – Paperless-Status *gezahlt*, Arbeitsvorrat erledigt.
- Scheitert eine Quelle, bleibt der Lauf ausgeführt; die Antwort nennt die Position zur Nacharbeit.

## Pauschalen

Je Person mit Vergütungsart `UL`/`EA`: bezahlte Trainerentgelte im Kalenderjahr (Zahldatum) + Positionen offener Läufe (Ausführungstag im Jahr).
Hinweis ab `warnung_prozent` der Jahresgrenze, Warnung darüber mit dem übersteigenden Betrag (`pauschalenHinweis`). Der Hinweis wird an
der Position gespeichert. Grenzen als Einstellung (Standard 3.300 € / 960 €).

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

- Eingangsrechnungen auf Papier/PDF ohne XML als Quelle (heute nur über FI-Belege oder freie Position).
- Prüfung der E-Rechnung gegen das XRechnung-Schema; Buchungsvorschlag in den FI-Belegen aus der E-Rechnung.
- Gutschrift-PDF für selbstständige Trainer, Jahreserklärung zur Pauschale.
- Abgleich der Sammelbuchung im Bankimport (heute: Positionen einzeln wie bisher).
- Schreibende MCP-Werkzeuge (Claude legt Läufe an) – mit OAuth und Rechten je Funktion.
