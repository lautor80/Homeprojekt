# Kontoauszüge (PDF) in den FI-Belegen

Stand 01.01.2027. PDF-Auszüge der Bank werden beim Hineinziehen erkannt, nach Paperless abgelegt und Zeile für Zeile den FI-Buchungen zugeordnet.

| Teil | Wo |
|---|---|
| Lesen und Abgleichsregeln (ohne Datenbank) | `modules/tco/server/fi/auszug-lesen.ts` |
| Fotografierte Auszüge | `fi/auszug-foto.ts` (Sparkasse) und `fi/auszug-foto-bank.ts` (Bank 1 Saar), beide ohne Datenbank, `fi/auszug-scan.ts` (Seiten lesen im Hintergrund), Texterkennung `server/src/lib/bildtext.ts` (`dokumentZeilen`) |
| Ablage, Zuordnung, Übersicht | `fi/auszug.ts`, `fi/auszug-routes.ts` (`/fi/auszuege…`) |
| Tabellen (Migrationen 262, 289) | `tco.bank_auszug` (aus 249, erweitert), `tco.bank_auszug_zeile`, `tco.bank_auszug_buchung` (Änderungsbeleg `FIBELEG`) |
| Oberfläche | `web/fi/FiAuszuege.tsx` (Dialog, hängt an der Seite), `web/fi/auszug.ts` (Öffnen von überall), `fiBelegZiel` |
| Paperless | Kontext `fi.kontoauszug`, Dokumenttyp „Kontoauszug“; Feld „SAP“ = true schon bei der Ablage (Hineinziehen und Bankabruf) |

## Regeln

- **Erkennen am Inhalt**, nicht am Dateinamen: `POST /fi/belege/hochladen` mit `auszugErkennen` legt einen Auszug nicht als Beleg ab, die Oberfläche öffnet den Dialog. Unterstützt sind Auszüge der Bank 1 Saar (Volks- und Raiffeisenbanken) als PDF, Foto oder Scan und fotografierte oder gescannte Zettel aus dem Auszugsdrucker der Sparkasse. Andere PDFs laufen wie bisher als FI-Beleg.
- **Verlässlich oder gar nicht:** Alter Kontostand + Zeilen müssen den neuen Kontostand ergeben, sonst wird nichts abgelegt.
- **Zuordnung:** gleicher Betrag, jede Buchung nur einmal. Sicher ist der gleiche Buchungs- oder Wertstellungstag, bis 5 Tage nur bei eindeutigem Treffer oder passendem Text. Bis 14 Tage wird vorgeschlagen und muss bestätigt werden. Sammelgutschriften treffen alle Buchungen mit gleichem Tag und gleicher externer Nummer. Stornierte und von Hand gegengebuchte Doppelbuchungen bleiben außen vor.
- **Gespeichert wird genau, was angezeigt wurde.** Der Server prüft Summe, Konto, Storno und ob die Buchung noch frei ist.
- **Der Auszug zählt nicht als Beleg** – sonst sähe eine Zahlung ohne Rechnung belegt aus. Ausnahme (`auszugIstBeleg`): Kontoabschluss („Abschluss …“; Einzelposten nur, wenn die Anlage in Summe passt), Rücklastschriftgebühren und Darlehensraten („Teilzahlung Darlehen“), weil es dazu keine anderen Unterlagen gibt (Torsten, 01.01.2027; Bestand: Migration 291). Eine Rate steht auf zwei Auszügen und bekommt nur einen als Beleg. Im Einzelfall setzt „Kontoauszug genügt“ den Auszug als Beleg.
- Auszüge gelten nicht als Dauerbeleg (`dauerbelege`): Der Auszug vom November belegt nicht die Gebühr vom Dezember.
- **Nachziehen:** Nach dem Buchen aus dem Bankimport und über „Offene Zeilen erneut abgleichen“ werden offene Zeilen nachträglich zugeordnet. Wird eine Buchung storniert, wird ihr Platz frei.
- Dieselbe Datei oder Nummer wird nicht zweimal abgelegt; liegt das PDF schon in Paperless, wird dieses Dokument benutzt.
- IBAN, BIC und Mandatsangaben Dritter werden nicht gespeichert.
- **Übersicht je Konto:** Die Auszüge stehen nach FI-Konto gruppiert (`modules/tco/web/fi/auszuggruppen.ts`), fehlende Auszüge und offene Zeilen beim jeweiligen Konto.

**Jahr der Zeilen:** Der Auszug nennt nur Tag und Monat. `mitJahr()` nimmt das Jahr, mit dem der Tag im Zeitraum des Auszugs liegt – auch bei Auszügen über ein ganzes Jahr (Darlehen, Konto 654).

**Wertstellung „30.02.“:** Beim Darlehen rechnet die Bank mit 30 Tagen je Monat. Gibt es den Wertstellungstag nicht, gilt der Buchungstag (`wertTag()`).

Per FinTS abgerufene PDF-Auszüge (siehe [Bankabruf](bankabruf.md)) werden wie bisher nur abgelegt. Zum Auslesen dieselbe Datei hineinziehen; sie wird dann nicht doppelt abgelegt.

## Fotografierte Auszüge der Sparkasse (Konto 1210, 31.12.2026)

- **Texterkennung im Container** (PP-OCRv4, wie beim Zählerfoto), keine KI, kein fremder Dienst, keine Kosten. tesseract las die schräg fotografierten Beträge nicht zuverlässig und dient nur dem schnellen Erkennen (erste zwei Seiten).
- **Eine Datei, mehrere Auszüge:** Jeder Zettel wird an seiner Kopfzeile erkannt und einzeln gerade gerechnet. Zettel vom selben Auszug (Blatt, Anlage) gehören zusammen, auch über Seiten hinweg; doppelt fotografierte zählen einmal. Das PDF kommt einmal nach Paperless, `bank_auszug` hat je Auszug eine Zeile, `bank_auszug_zeile.seite` die Seite im PDF.
- **Mehrere Lesungen:** Geht ein Auszug nicht auf, werden seine Seiten in anderer Größe noch einmal gelesen (bis zu dreimal), je Zettel zählt die beste Lesung.
- **Kontrolle:** Alter Stand + Zeilen = neuer Stand, und aufeinanderfolgende Auszüge müssen anschließen. Verdeckt ein Haken eine Ziffer des Kontostands oder fehlt ein Vorzeichen, entscheidet die Rechnung, aber nur bei genau einer Lösung. Sonst wird nichts abgelegt.
- **Hintergrund:** etwa 15 Sekunden je Seite, eine Datei nach der anderen. `POST /fi/auszuege/pruefen` antwortet solange mit `laeuft`, `GET /fi/auszuege/lesen` liefert den Stand; das Ergebnis bleibt eine Stunde im Speicher.
- **Konto:** Auszüge gibt es für Konten mit Bankdatei und für von Hand gebuchte Konten außer der Barkasse. Ist die IBAN noch unbekannt, schlägt das Portal das Konto vor, das wie die Bank heißt.
- **Entgelte:** „Entgeltabrechnung“ und Kartenentgelt der Sparkasse sind mit dem Auszug belegt. Die Posten stammen aus der Anlage, die nach Betrag und Abrechnungstag zugeordnet wird.
- **Alte Stornos** aus der Altdatenbank („Storno 36583: …“, ohne Verweis) heben sich mit ihrer Buchung auf.

## Fotografierte Auszüge der Bank 1 Saar (01.01.2027)

Torsten: „Sorge dafür, dass 3508 auch ausgelesen und per Foto als Kontoauszug importiert werden kann. Diese Funktion ist zusätzlich zum regulären PDF-Import zu bauen.“ Das PDF der Bank läuft unverändert über die Textebene.

- **Eine Auswertung:** `bankFotoLesen` schreibt aus den Textstellen denselben Text, den das PDF enthält, und gibt ihn an `auszugLesen`. Jahr, Anlagen, Entgelte und das Weglassen von IBAN und Mandat gelten damit für beide Wege.
- **Zeilen und Beträge** werden auf jeder Seite von oben nach unten gepaart, weil die Beträge auf gewölbtem Papier bis zu einer halben Zeile höher liegen. Anzahl und Lage müssen passen.
- **Kontrolle je Seite:** Stand oder Übertrag oben + Zeilen = Übertrag oder Stand unten, und die Seiten müssen aneinander anschließen. Nur Seiten, die nicht aufgehen, werden in anderer Größe neu gelesen; bleibt es dabei, nennt die Meldung die Seite. Fehlt ein S oder H, entscheidet die Rechnung, aber nur bei genau einer Lösung. Eine unlesbare Anlage hält den Auszug nicht auf, dann fehlen nur die Einzelposten.
- **Reihenfolge** nach der aufgedruckten Seitenzahl; doppelt fotografierte Seiten zählen einmal. `blatt` ist die aufgedruckte Seite, `seite` die im PDF.
- **Umlaute:** PP-OCR kennt keine und verwechselt O/0 und l/1. Jede Seite wird deshalb zusätzlich mit tesseract gelesen; dessen Schreibweise gilt nur bei sonst gleichen Zeichen (`mitUmlauten`), Zahlen bleiben. Der Abgleich mit den Buchungen vergleicht ohne Umlautpunkte.
- **Fotos statt PDF:** `web/src/scan-fotos.ts` macht im Browser aus den gewählten Bildern ein PDF, **Scannen** nutzt den vorhandenen Scan-Dialog. Der Server bekommt immer ein PDF. Fotos, die auf eine Buchung gezogen werden, bleiben Belege.

## Offene Zeilen buchen (31.12.2026)

Torsten: „warum erweitern wir das nicht, dass er genau wie bei der Bank 1 Saar auch Buchungsvorschläge direkt erstellt?“ Bestehende Buchungen werden nur verknüpft, neue Zeilen bekommen Vorschlag und Verknüpfung.

- `fi/auszug-buchen.ts` gibt offene Zeilen als `GeleseneDatei` an `bankAbgleich`. Kontierung, Rechnungen und Belege schlägt damit derselbe Code vor wie bei CSV, camt und FinTS. `POST /fi/bank/auszug` liefert sie, `GET /fi/auszuege/offen` zählt sie je Konto.
- **Ohne eigenen Abgleich in `bankAbgleich`:** Die Zeilen sind schon mit den Buchungen abgeglichen. Unsichere Treffer stehen als „Vielleicht schon gebucht“ dabei und gelten nie als sicher.
- **Schlüssel** aus Auszug und Position statt aus dem Inhalt: Zwei gleiche Entgelte am selben Tag bleiben einzeln buchbar. Beim Buchen wird der Auszug gesperrt; hat die Zeile inzwischen eine Buchung, wird nichts gebucht (409).
- **Verknüpfung** in derselben Transaktion wie die Buchung (`verknuepfen`), bei Entgelten samt Beleg.
- **Gegenkonto:** Entgelte auf das Konto, auf das verknüpfte Entgelte dieses Bankkontos bisher gingen, sonst 4970, beim Darlehen (Kennzahl BK) 2100. Sonst zählt der längste gemeinsame Textanfang früherer Buchungen, weil der Auszug Name und Zweck nicht trennt.
- **Keine Automatik:** Aus Auszügen wird nur auf Klick gebucht.
- **Konten:** `bankkonten` und `auszugKonten` (`/fi/init`). Für Konten ohne Bankdatei nimmt `POST /fi/buchen` im Modus „bank“ nur Umsätze mit Auszugszeile an.

Den Dialog öffnet auch der Knopf **Kontoauszüge** in „Bankumsätze buchen“ und im bisherigen Bankimport (Torsten, 31.12.2026), für alle Konten mit Auszügen.

**Aus Paperless wählen** liest ein Dokument, das schon in Paperless liegt (`dok` statt `inhalt`). Es wird nicht noch einmal abgelegt. Zulässig sind FI-Belege und der Dokumenttyp „Kontoauszug“.
