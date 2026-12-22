# Konzept: Euroflex-Rechnungen festschreiben, Korrektur nachvollziehbar, Sammelrechnung prüfen

Stand 21.12.2026 – Ergebnis des Gesprächs, **teilweise umgesetzt**: die Warnung bei verschiedenen Rechnungsempfängern in der
Sammelrechnung ist seit #924 da; Festschreiben und Korrektur mit gleicher Nummer sind noch offen. Ergebnis der fachlichen Prüfung des Repos am 21.12.2026
und des Gesprächs dazu. Zu den Regeln für Rechnungsnummern und Korrekturen kurz den Steuerberater fragen (siehe offene Fragen).

## 1. Ausgangslage

| # | Befund | Wo im Code |
|---|---|---|
| 1 | **Korrektur überschreibt die Rechnung.** „Rechnung korrigieren“ öffnet die Aufträge wieder; das erneute Erzeugen vergibt dieselbe Nummer und dasselbe Datum, das Portal kennt danach nur noch den neuen Stand. Was der Kunde ursprünglich bekommen hat, ist im Portal nicht mehr abrufbar. **„Rechnung entfernen“** löscht Nummer und Datum am Auftrag – die Aufträge gelten wieder als *Offen*, obwohl der Kunde die Rechnung hat. | `server/index.ts` (`/rechnungen`, `/rechnungen/korrigieren`), `rechnung-korrektur.ts` |
| 2 | **Rechnungen sind nicht eingefroren.** Am Auftrag stehen nur `faktura` und `fakturadatum`. Beträge, Steuersatz (`firma.ust_satz`), Firmendaten, Empfänger und Anschriften werden bei **jedem** Druck und jeder E-Rechnung neu aus den aktuellen Stammdaten gelesen. Zieht ein Kunde um oder ändert sich der Steuersatz, zeigt ein Nachdruck etwas anderes als die verschickte Rechnung. | `rechnungsdaten()` in `xrechnung.ts`, `rechnungPdf()` in `pdf/rechnung.ts`, `firmaLesen()`/`adresseLesen()` in `data.ts` |
| 3 | **Sammelrechnung prüft den Empfänger nicht.** Der Server nimmt Aufträge verschiedener Rechnungsempfänger in eine Sammelrechnung; Empfänger und Anschrift kommen dann aus dem ersten Auftrag. Bisher nur ein Hinweis im Handbuch. | `server/index.ts` (`/rechnungen`, `sammel = true`), `kaeufer()` in `data.ts` |

Gut gelöst und nicht Teil dieses Konzepts: Reverse Charge / Drittland (`format.ts`), lückenlose Nummernvergabe (`naechsteNummer`),
Paperless-Versionen beim Neudruck (`paperless-version.ts`, ab Paperless 3.0).

## 2. Entscheidungen aus dem Gespräch (21.12.2026)

1. **Arbeitsweise bleibt:** Eine falsche Rechnung wird korrigiert und neu geschickt – **mit derselben Rechnungsnummer**
   (vorbehaltlich Steuerberater, Frage F1).
2. **Paperless hält die Geschichte:** Die korrigierte Rechnung kommt als **neue Dateiversion an dasselbe Paperless-Dokument**
   (Funktion vorhanden). Die alte Version bleibt unverändert erhalten. In einer **Notiz** am Dokument steht, was sich geändert hat
   und auf welche Fassung sich die Korrektur bezieht.
3. **Festschreiben in eigenen Tabellen** (Kopf und Positionen, wie VBRK/VBRP in SAP) – **nicht** als JSON-Feld und **nicht** durch
   Zurückrechnen aus den Änderungsbelegen (zu fehleranfällig: fehlt ein Beleg, stimmt der Nachdruck unbemerkt nicht).
4. **Sammelrechnung mit verschiedenen Empfängern:** keine Sperre, sondern Warnung beim Erstellen der Sammelrechnung (nicht beim Druck), die sagt, was passiert.
5. **Dokumentation für Anwender ist Pflicht:** Wie ein Beleg zum nächsten kommt (Auftrag → Rechnung → Korrektur → Paperless),
   wo was abgelegt ist (Tabellen, Ablageordner, Paperless) – beschrieben **und bebildert** (Abschnitt 8).

## 3. Datenmodell (neu, Migration im Modul `transport`)

### `transport.rechnungen` – Rechnungskopf je Fassung

| Feld | Inhalt |
|---|---|
| `faktura` | Rechnungsnummer (wie heute am Auftrag) |
| `fassung` | 1 = Original, 2 = erste Korrektur … **Schlüssel: (`faktura`, `fassung`)** |
| `status` | `gueltig` · `ersetzt` (durch eine Korrektur) · `storniert` (siehe Abschnitt 5) |
| `art` | `EINZEL` · `SAMMEL` |
| `fakturadatum`, `faellig_am`, `zahlungsziel_tage` | Rechnungsdatum (bleibt bei Korrekturen gleich), Fälligkeit, Ziel zum Zeitpunkt der Erstellung |
| `empfaenger_adrnr` + `empfaenger_name`, `_name2`, `_strasse`, `_plz`, `_ort`, `_land`, `_ustid`, `_email`, `_gln` | **Kopie** der Anschrift zum Erstellungszeitpunkt (Rechnungsempfänger, sonst Kunde) |
| `lieferort_*` | Kopie des Lieferorts (Markt mit GLN), falls einheitlich |
| `firma_*` | Kopie der Firmendaten: Name, Anschrift, USt-IdNr., Steuernummer, Bankverbindung, Kontakt |
| `ust_satz` | Steuersatz zum Erstellungszeitpunkt |
| `netto`, `steuer`, `brutto` | Summen |
| `steuerhinweise` | Texte wie Reverse Charge, Drittland, Grund ohne MwSt. |
| `vermerk` | bei Korrekturen Pflicht: was geändert wurde |
| `korrektur_von_fassung` | Bezug: welche Fassung diese ersetzt |
| `erstellt_am`, `erstellt_von` | wer, wann |
| `paperless_id`, `paperless_version` | Ablage in Paperless (Dokument und Dateiversion dieser Fassung) |
| `nachgebildet` | `true` bei Altbestand (Abschnitt 7) |

### `transport.rechnung_positionen` – Positionen je Fassung

`faktura`, `fassung`, `posnr`, `auftragsnr`, `text`, `produkt`, `menge`, `preis`, `netto`, `steuerkategorie` (S/AE/O/E),
`steuersatz`, `lieferort_*` (wenn je Position verschieden), `ordernummer`, `leistung_von`, `leistung_bis`.

### Schutz

- **Trigger:** Zeilen sind nach dem Anlegen unveränderlich – erlaubt ist nur der Wechsel von `status` und das Nachtragen von
  `paperless_id`/`paperless_version`. Löschen ist gesperrt (gleiches Muster wie bei den Änderungsbelegen).
- Je `faktura` höchstens **eine** Fassung mit `status = 'gueltig'` (Unique-Index mit Bedingung).
- Am Auftrag bleiben `faktura`, `fakturadatum`, `bezahlt_am` wie heute – Auftragsliste, Filter und Abrechnungsstatus ändern sich nicht.

## 4. Ablauf

```ablauf
Buchhaltung: offene Aufträge auswählen, Einzel- oder Sammelrechnung
Portal: Nummer vergeben, Rechnungsdaten einmal berechnen und als Fassung 1 festschreiben
Portal: PDF mit ZUGFeRD und XRechnung aus der Fassung erzeugen, in Paperless und Auftragsordner ablegen
Buchhaltung: versenden
Buchhaltung: bei Fehler „Rechnung korrigieren“ mit Vermerk, Auftrag ändern
Portal: Fassung 2 festschreiben, Fassung 1 auf „ersetzt“, neue Dateiversion in Paperless mit Notiz
Buchhaltung: korrigierte Rechnung versenden
```

- **Erzeugen:** `rechnungsdaten()` wird wie heute einmal ausgeführt; das Ergebnis wird in Kopf und Positionen geschrieben
  (gleiche Transaktion wie die Nummernvergabe).
- **Nachdruck, erneuter Versand, E-Rechnung, Archiv, Sammelversand:** lesen **nur noch die gültige Fassung** – nie mehr die
  Stammdaten. Ein Nachdruck ist damit bytegleich zur ersten Erzeugung (bis auf Erzeugungsdatum im PDF-Kopf).
- **Ältere Fassung ansehen:** im Auftrag unter *Rechnung* eine Liste der Fassungen mit Datum, Vermerk und „PDF anzeigen“
  (erzeugt aus der festgeschriebenen Fassung bzw. holt die Version aus Paperless).
- **Korrektur:** wie heute (Vermerk Pflicht, ganze Sammelrechnung). Neu: beim erneuten Erzeugen entsteht Fassung n+1, die alte
  wird `ersetzt`. In Paperless `alsVersion()` mit Label „Korrektur 2 vom TT.MM.JJJJ (ersetzt Fassung 1)“ und eine Notiz
  (`notizAnlegen`): „Fassung 2 vom …, ersetzt Fassung 1 vom …: <Vermerk>. Geändert: Betrag 1.200,00 → 1.150,00 €; Anschrift …“ –
  die Liste der Änderungen ergibt sich aus dem Vergleich der beiden Fassungen.
- **Fallback:** Kann Paperless keine Versionen (Ergebnis `neu`), wird die Korrektur ein eigenes Dokument mit derselben
  Rechnungsnummer im Feld *Auftrag* und der Notiz mit Bezug auf das alte Dokument.

## 5. „Rechnung entfernen“

| Lage | Verhalten neu |
|---|---|
| Rechnung **noch nicht versendet und nicht in Paperless** (z. B. sofort nach dem Erzeugen bemerkt) | wie heute erlaubt: Aufträge wieder offen; die Fassung bleibt mit `status = 'storniert'` und Grund stehen, die Nummer wird nicht neu vergeben |
| Rechnung **versendet oder in Paperless** | Entfernen gesperrt mit Meldung „Rechnung wurde bereits versendet – bitte korrigieren“. Nur wenn sie fachlich ganz entfallen muss: **Storno** (Abschnitt 9, offene Frage F2) |

Damit gilt ein Auftrag nie mehr als *Offen*, während beim Kunden eine gültige Rechnung liegt.

## 6. Sammelrechnung: Empfänger prüfen – Warnung, keine Sperre

Entscheidung 21.12.2026: Verschiedene Empfänger in einer Sammelrechnung können fachlich vorkommen, deshalb **keine harte Sperre**,
sondern eine **Warnung beim Erstellen der Sammelrechnung** (nicht erst beim Druck), die genau sagt, was passieren wird.

- **Server:** Die Rechnungsanlage bekommt einen Prüflauf (`pruefen = true`, wie bei *Rechnung korrigieren*). Er liefert je
  Empfänger (`coalesce(rechnungsempfaenger, kunde)`) die Aufträge und welcher Empfänger mit welcher Anschrift auf der Rechnung steht.
  Erzeugt wird erst mit `bestaetigt = true`; die Bestätigung steht im Änderungsbeleg.
- **Oberfläche:** Bei mehr als einem Empfänger beim Klick auf *Sammelrechnung*, bevor die Nummer vergeben wird, eine Rückfrage, z. B.
  „Die markierten Aufträge haben 2 verschiedene Rechnungsempfänger: Muster GmbH (1001, 1002), Beispiel AG (1003).
  Auf der Sammelrechnung steht nur **Muster GmbH, Musterstraße 1, 12345 Musterstadt** – Auftrag 1003 wird damit an Muster GmbH
  berechnet.“ Knöpfe **Trotzdem erzeugen** und **Abbrechen**. Bei einem einzigen Empfänger keine Rückfrage.
- Klein und unabhängig – kann **zuerst** als eigener Pull Request kommen.

## 7. Altbestand

Für vorhandene Rechnungen gibt es kein festgeschriebenes Original. Vorschlag: Bei der Migration je vorhandener `faktura` eine
Fassung 1 aus den **heutigen** Daten nachbilden, `nachgebildet = true`. Die Oberfläche zeigt dazu „nachgebildet am … – maßgeblich
ist das PDF in Paperless“. Rechnungen ohne Paperless-Dokument werden in einer Liste gemeldet.

## 8. Dokumentation (Pflicht im selben Pull Request)

**Anwenderhandbuch** (`modules/transport/anwenderhandbuch/rechnungen.md`, Zielgruppe Buchhaltung):

- neuer Abschnitt **„Wie ein Beleg zum nächsten kommt“** mit `ablauf`-Skizze: Auftrag → Rechnung (Fassung 1) → Versand →
  Korrektur (Fassung 2) → Paperless-Versionen → Zahlungseingang.
- neuer Abschnitt **„Wo liegt was?“** als Tabelle: Rechnungskopf und Positionen im Portal (festgeschrieben), PDF im Ablageordner
  des Auftrags, PDF und alle Fassungen in Paperless (Versionen, Notiz), E-Rechnung im PDF und als XML.
- Abschnitte *Rechnung korrigieren* und *Rechnung entfernen* an das neue Verhalten anpassen; *Sammelrechnung* um die Prüfung ergänzen.
- **Bilder** (nach den Regeln in `docs/portal/anwenderhandbuch.md`, erfundene Firmen und Beträge):
  Auftrag mit Fassungsliste · Rückfrage Korrektur · Paperless-Dokument mit zwei Versionen und Notiz ·
  Meldung „bereits versendet“ beim Entfernen · Warnung „verschiedene Rechnungsempfänger“ vor der Sammelrechnung.

**Technik-Doku** (`docs/transport/rechnungen.md`): Tabellen `transport.rechnungen` / `transport.rechnung_positionen` mit Feldern,
Schutz-Trigger, Ablauf beim Erzeugen, Korrigieren, Entfernen; Verweis auf dieses Konzept.
**Landschaft:** `npm run doku:landschaft` (Ebene 4 Daten) neu erzeugen.

## 9. Offene Fragen für die Besprechung

| # | Frage |
|---|---|
| F1 | **Steuerberater:** Korrektur mit derselben Nummer und neuer Fassung (mit Bezug auf das Original) – reicht das, oder lieber eigene Nummer für die Korrektur? Das Datenmodell trägt beides. |
| F2 | Soll es ein echtes **Storno** (Rechnung entfällt ganz, z. B. Auftrag storniert) geben – als eigene Gutschrift mit Nummer aus einem eigenen Nummernkreis? |
| F3 | Bleibt in Paperless die alte Dateiversion wirklich unverändert abrufbar? Einmal mit der laufenden Paperless-Version testen. |
| F4 | Zahlungseingang bei Korrektur: Bleibt „bezahlt“ stehen (heute ja), oder bei geändertem Betrag zurücksetzen bzw. Differenz anzeigen? |
| F5 | Altbestand nachbilden (Abschnitt 7) – ja, oder erst ab Umstellung festschreiben? |
| F6 | Wer sieht ältere Fassungen – alle mit Recht *Aufträge anzeigen* oder nur die Buchhaltung? |

## 10. Umsetzung in Schritten

1. **Sammelrechnung: Warnung bei verschiedenen Empfängern** (Abschnitt 6) – klein, sofort.
2. **Festschreiben:** Migration, Schreiben beim Erzeugen, PDF/ZUGFeRD/XRechnung/Archiv/Sammelversand lesen die Fassung; Tests:
   Nachdruck nach geänderter Adresse und geändertem Steuersatz ist unverändert.
3. **Korrektur als Fassung** mit Paperless-Version und Notiz, Fassungsliste im Auftrag, neues Verhalten beim Entfernen.
4. **Altbestand** nachbilden (nach F5).
5. **Handbuch und Bilder** – jeweils im Pull Request des Schritts, den sie beschreiben.

Nicht Teil dieses Konzepts: **Mahnwesen** für Euroflex-Kunden (eigenes Thema).
