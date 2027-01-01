# FI-Belege: neue Ansicht

Torsten, 23.12.2026: Alle Vorschläge aus dem Entwurf einbauen, den bisherigen Stand bestehen lassen und zum Umschalten anbieten – ergänzend, nicht ersetzend.

- **Umschalter:** Knopf im Kopf (`AnsichtKnopf`), persönliche Einstellung `fi.ansicht` (`bisher` | `neu`, Vorgabe `bisher`). `FiBelege` wählt zwischen `FiBisher` (`FiBelege.tsx`, unverändert bis auf den Knopf und den Hinweis „Kein Beleg nötig“) und `FiNeu` (`modules/tco/web/fi/neu/`).
- **Seiten:** Liste mit Aufgabenleiste und Seitenbereich (`FiNeu`, `BuchungsDetail`), `?seite=belege` (`FehlendeBelege`), `?seite=bank` (`Bankumsaetze`). Regeln ohne Oberfläche in `neu/regeln.ts`. Dialoge sind dieselben wie bisher.
- **Bankimport:** Zustand und Abläufe liegen in `fi/bankimport.ts` (`useBankimport`), genutzt vom bisherigen Dialog und von der neuen Seite. Gebucht wird in beiden über `POST /fi/buchen`. Die neue Seite lädt abgerufene Umsätze beim Öffnen mit `automatik: false` – Öffnen bucht nie.
- **Rollen (24.12.2026):** Ab 1201 px Breite und 40rem Höhe stehen Seitenkopf, Aufgabenleiste und Filter fest (`fi-n--fest`); nur die Liste rollt, der Seitenbereich bei Bedarf für sich. Sonst rollt die Seite.
- **Beleg im Seitenbereich:** Der Knopf mit der Belegnummer öffnet das Dokument in Paperless (`paperlessUrl` aus `GET /fi/init`, externe Adresse vor interner – ebenso `Paperless.ansichtUrl`). Bei mehreren Belegen wechselt ein Umschalter die Vorschau.

## Server

| Route | Zweck | Recht |
| --- | --- | --- |
| `GET /fi/aufgaben` | Zahlen der Aufgabenleiste ohne Paperless (Bankumsätze je Konto, ohne Beleg, Automatik) | `tco.fi:display` |
| `GET /fi/aufgaben/ueberweisungen` | offene Überweisungen an Einreicher (Paperless, daher getrennt) | `tco.fi:display` |
| `GET /fi/belege/fehlend` | Buchungen ohne Beleg mit den besten Treffern; `internenr` für eine Buchung, sonst `von`/`bis`/`konto` (Vorgabe 365 Tage), höchstens 300 | `tco.fi:display` |
| `POST /fi/belege/rechnung` | Rechnung(en) der Buchung bei Bedarf in Paperless ablegen und als Beleg anhängen | `tco.fi:buchen` |
| `GET /fi/belege/rechnung/:rgnr/pdf` | Vorschau einer noch nicht abgelegten Rechnung (nur mit Bezug zu einer Buchung) | `tco.fi:display` |
| `POST /fi/kein-beleg`, `POST /fi/kein-beleg/aufheben` | Markierung mit Pflicht-Grund setzen bzw. zurücknehmen | `tco.fi:buchen` |
| `PUT /fi/bank/entwurf` | angefangene Kontierung je Umsatz merken bzw. verwerfen | `tco.fi:buchen` |

- **Mehrere Gegenkonten (24.12.2026):** `aufteilung` je Zeile (`fi/daten.ts`), je Konto summiert, Vorzeichen der Zeile. Liste: Unterzeilen mit Teilbetrag, ab sechs Konten fünf und „+ n weitere“; Seitenbereich: alle. Mehrere Zeilen auf demselben Gegenkonto zählen als eins. Hat die Buchung auf dem Konto der Zeile selbst mehrere Zeilen, stehen nur die Kontonamen da (`betrag` null), weil die Beträge für die ganze Buchung gelten.
- **Kontierung ändern (27.12.2026):** Knopf am Gegenkonto, Warnkasten und Filter bei Soll ≠ Haben, siehe [FI-Belege](fi-belege.md#kontierung-ändern).
- **Belegvorschläge** (`fi/belegfehlt.ts`, `vorschlaegeBilden`): Punkte für Betrag, Rechnungsnummer im Titel, Absender und Zeitraum (10 Tage vor bis 60 Tage nach dem Belegdatum). `genau` nur bei Betrag + Zeitraum + (Absender oder Nummer) und ohne gleich guten zweiten Treffer; nur das wird vorausgewählt. Dazu der Dauerbeleg wie im Bankimport (nur für die ersten 60 Buchungen). In der Kontrollliste abgelehnte Paare entfallen.
- **Rechnung der Buchung (28.12.2026, `fi/rechnungsbeleg.ts`):** Hat die Buchung einen Rechnungsbezug (`fibuchungen.rgnr_txt`), zählt nur ein Beleg, dessen Titel diese Rechnung nennt. Ihre Rechnung steht als erster Vorschlag (`rgnr`), auch ohne Paperless-Dokument (`id` < 0); „Zuordnen“ ruft dann `POST /fi/belege/rechnung` (ablegen und an alle Buchungen der Rechnung hängen). Vorschau: `GET /fi/belege/rechnung/:rgnr/pdf`, legt nichts ab. Siehe [Online-Zahlung](online-zahlung.md#rechnung-als-beleg).
- **Online-Posten (30.12.2026):** `Zeile.online` (`onlineStand`) zeigt je Zeile des Verrechnungskontos „offen“ oder „ausgeglichen mit Beleg …“, Filter `offen`, Summe über alle Zeiträume aus `onlineOffen` der Liste. `GET /fi/buchung/:nr` liefert `rechnungen` (Nummer, Konto, Betrag, Stand, Paperless-Dokument) für Seitenbereich und Belegdialog; der Belegdialog beginnt mit der Rechnung der angeklickten Zeile. Siehe [Online-Zahlung](online-zahlung.md).
- **Kein Beleg nötig:** `tco.fi_kein_beleg` (Migration 261, Änderungsbeleg `FIBELEG`). Zählt nicht in Kachel „Buchungen ohne Beleg“, Belegautomatik und Aufgabenleiste; erscheint in Liste, Belegdialog und Kassenprüfung. `belegeZuordnen` löscht die Markierung. Gesammelt unter „Fehlende Belege“: Buchungen anhaken, ein Grund für alle (eine Transaktion, höchstens 1000 Belegnummern). Textfilter und Kontenauswahl (`fehlendeFiltern`, Geld- oder Gegenkonto) wirken sofort im Browser; gesammelt wird nur, was angezeigt ist.
- **Angefangene Kontierung:** `tco.fi_import_entwurf`, Schlüssel = Prüfsumme aus Datum, Betrag, Name, Zweck und laufender Nummer (`fi/entwurf.ts`, vor dem Maskieren gebildet). Gelöscht beim Buchen, sonst nach 120 Tagen.
- **Kein doppeltes Buchen (28.12.2026):** `fibuchungen.bank_schluessel` (Migration 281) hält an der Geldkonto-Zeile fest, aus welchem Umsatz gebucht wurde (gleicher Schlüssel wie oben, auch bei der Automatik). `umsaetzeBuchen` prüft ihn nach der Buchungssperre und lehnt mit 409 ab, wenn es dazu eine nicht stornierte Buchung gibt; die ganze Auswahl bleibt dann ungebucht. Der Abgleich erkennt den Umsatz zuerst am Schlüssel. Buchungen von vorher und solche ohne Schlüssel (API) erkennt weiter der Abgleich nach Rechnung, Zahler, Betrag und Tag.

Tests: `server/test/tco_fi_neue_ansicht.test.ts`, `server/test/tco_fi_neue_ansicht_regeln.test.ts`, `server/test/tco_fi_rechnungsbeleg.test.ts`, `e2e/tests/fi-neu.spec.ts`.
