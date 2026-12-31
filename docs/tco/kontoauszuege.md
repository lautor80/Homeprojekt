# Kontoauszüge (PDF) in den FI-Belegen

Stand 31.12.2026. PDF-Auszüge der Bank werden beim Hineinziehen erkannt, nach Paperless abgelegt und Zeile für Zeile den FI-Buchungen zugeordnet.

| Teil | Wo |
|---|---|
| Lesen und Abgleichsregeln (ohne Datenbank) | `modules/tco/server/fi/auszug-lesen.ts` |
| Fotografierte Sparkassen-Auszüge | `fi/auszug-foto.ts` (Auswertung, ohne Datenbank), `fi/auszug-scan.ts` (Seiten lesen im Hintergrund), Texterkennung `server/src/lib/bildtext.ts` (`dokumentZeilen`) |
| Ablage, Zuordnung, Übersicht | `fi/auszug.ts`, `fi/auszug-routes.ts` (`/fi/auszuege…`) |
| Tabellen (Migrationen 262, 289) | `tco.bank_auszug` (aus 249, erweitert), `tco.bank_auszug_zeile`, `tco.bank_auszug_buchung` (Änderungsbeleg `FIBELEG`) |
| Oberfläche | `web/fi/FiAuszuege.tsx` (Dialog, hängt an der Seite), `web/fi/auszug.ts` (Öffnen von überall), `fiBelegZiel` |
| Paperless | Kontext `fi.kontoauszug`, Dokumenttyp „Kontoauszug“; Feld „SAP“ = true schon bei der Ablage (Hineinziehen und Bankabruf) |

## Regeln

- **Erkennen am Inhalt**, nicht am Dateinamen: `POST /fi/belege/hochladen` mit `auszugErkennen` legt einen Auszug nicht als Beleg ab, die Oberfläche öffnet den Dialog. Unterstützt sind PDFs der Bank 1 Saar (Volks- und Raiffeisenbanken) und fotografierte oder gescannte Zettel aus dem Auszugsdrucker der Sparkasse. Andere PDFs laufen wie bisher als FI-Beleg.
- **Verlässlich oder gar nicht:** Alter Kontostand + Zeilen müssen den neuen Kontostand ergeben, sonst wird nichts abgelegt.
- **Zuordnung:** gleicher Betrag, jede Buchung nur einmal. Sicher ist der gleiche Buchungs- oder Wertstellungstag, bis 5 Tage nur bei eindeutigem Treffer oder passendem Text. Bis 14 Tage wird vorgeschlagen und muss bestätigt werden. Sammelgutschriften treffen alle Buchungen mit gleichem Tag und gleicher externer Nummer. Stornierte und von Hand gegengebuchte Doppelbuchungen bleiben außen vor.
- **Gespeichert wird genau, was angezeigt wurde.** Der Server prüft Summe, Konto, Storno und ob die Buchung noch frei ist.
- **Der Auszug zählt nicht als Beleg** – sonst sähe eine Zahlung ohne Rechnung belegt aus. Ausnahme sind Entgelte der Bank: Kontoführung, wenn die Anlage des Auszugs in Summe zur Buchung passt, und Rücklastschriftgebühren. Im Einzelfall setzt „Kontoauszug genügt“ den Auszug als Beleg.
- Auszüge gelten nicht als Dauerbeleg (`dauerbelege`): Der Auszug vom November belegt nicht die Gebühr vom Dezember.
- **Nachziehen:** Nach dem Buchen aus dem Bankimport und über „Offene Zeilen erneut abgleichen“ werden offene Zeilen nachträglich zugeordnet. Wird eine Buchung storniert, wird ihr Platz frei.
- Dieselbe Datei oder Nummer wird nicht zweimal abgelegt; liegt das PDF schon in Paperless, wird dieses Dokument benutzt.
- IBAN, BIC und Mandatsangaben Dritter werden nicht gespeichert.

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

Den Dialog öffnet auch der Knopf **Kontoauszüge** in „Bankumsätze buchen“ und im bisherigen Bankimport (Torsten, 31.12.2026), für alle Konten mit Auszügen.

**Aus Paperless wählen** liest ein Dokument, das schon in Paperless liegt (`dok` statt `inhalt`). Es wird nicht noch einmal abgelegt. Zulässig sind FI-Belege und der Dokumenttyp „Kontoauszug“.
