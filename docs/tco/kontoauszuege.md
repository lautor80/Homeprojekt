# Kontoauszüge (PDF) in den FI-Belegen

Stand 24.12.2026. PDF-Auszüge der Bank werden beim Hineinziehen erkannt, nach Paperless abgelegt und Zeile für Zeile den FI-Buchungen zugeordnet.

| Teil | Wo |
|---|---|
| Lesen und Abgleichsregeln (ohne Datenbank) | `modules/tco/server/fi/auszug-lesen.ts` |
| Ablage, Zuordnung, Übersicht | `fi/auszug.ts`, `fi/auszug-routes.ts` (`/fi/auszuege…`) |
| Tabellen (Migration 262) | `tco.bank_auszug` (aus 249, erweitert), `tco.bank_auszug_zeile`, `tco.bank_auszug_buchung` (Änderungsbeleg `FIBELEG`) |
| Oberfläche | `web/fi/FiAuszuege.tsx` (Dialog, hängt an der Seite), `web/fi/auszug.ts` (Öffnen von überall), `fiBelegZiel` |
| Paperless | Kontext `fi.kontoauszug`, Dokumenttyp „Kontoauszug“; Feld „SAP“ = true schon bei der Ablage (Hineinziehen und Bankabruf) |

## Regeln

- **Erkennen am Inhalt**, nicht am Dateinamen: `POST /fi/belege/hochladen` mit `auszugErkennen` legt einen Auszug nicht als Beleg ab, die Oberfläche öffnet den Dialog. Unterstützt ist das Format der Bank 1 Saar (Volks- und Raiffeisenbanken). Andere PDFs laufen wie bisher als FI-Beleg.
- **Verlässlich oder gar nicht:** Alter Kontostand + Zeilen müssen den neuen Kontostand ergeben, sonst wird nichts abgelegt.
- **Zuordnung:** gleicher Betrag, jede Buchung nur einmal. Sicher ist der gleiche Buchungs- oder Wertstellungstag, bis 5 Tage nur bei eindeutigem Treffer oder passendem Text. Bis 14 Tage wird vorgeschlagen und muss bestätigt werden. Sammelgutschriften treffen alle Buchungen mit gleichem Tag und gleicher externer Nummer. Stornierte und von Hand gegengebuchte Doppelbuchungen bleiben außen vor.
- **Gespeichert wird genau, was angezeigt wurde.** Der Server prüft Summe, Konto, Storno und ob die Buchung noch frei ist.
- **Der Auszug zählt nicht als Beleg** – sonst sähe eine Zahlung ohne Rechnung belegt aus. Ausnahme sind Entgelte der Bank: Kontoführung, wenn die Anlage des Auszugs in Summe zur Buchung passt, und Rücklastschriftgebühren. Im Einzelfall setzt „Kontoauszug genügt“ den Auszug als Beleg.
- Auszüge gelten nicht als Dauerbeleg (`dauerbelege`): Der Auszug vom November belegt nicht die Gebühr vom Dezember.
- **Nachziehen:** Nach dem Buchen aus dem Bankimport und über „Offene Zeilen erneut abgleichen“ werden offene Zeilen nachträglich zugeordnet. Wird eine Buchung storniert, wird ihr Platz frei.
- Dieselbe Datei oder Nummer wird nicht zweimal abgelegt; liegt das PDF schon in Paperless, wird dieses Dokument benutzt.
- IBAN, BIC und Mandatsangaben Dritter werden nicht gespeichert.

Per FinTS abgerufene PDF-Auszüge (siehe [Bankabruf](bankabruf.md)) werden wie bisher nur abgelegt. Zum Auslesen dieselbe Datei hineinziehen; sie wird dann nicht doppelt abgelegt.
