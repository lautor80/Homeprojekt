# Onlinezahlungen (SumUp, PayPal, Theke)

## App „Onlinezahlungen“ (seit 29.12.2026)

Wunsch Torsten („fasse zusammen und nenn sie onlinezahlungen“): Die Apps „Zahlungen“ und „Zahlungsauswertung“ sind eine App, **Finanzen → Onlinezahlungen** (`/tco/zahlungen`, Reiter *Zahlungen* und `?tab=auswertung`). Entwürfe und Alternativen: Projektdateien `Konzepte/zahlungen-vereinheitlichen/`.

- **Eine Liste statt drei** (`modules/tco/server/zahlung/vorgaenge.ts`, GET `/zahlung/vorgaenge?von&bis`): `vorgaenge()` (rein) führt Abgleich, Zahlversuche und Vorkassen zusammen. Jeder Vorgang hat Stand (`KLAEREN`, `WARTET`, `UNTERWEGS`, `FERTIG`, `NICHT_BEZAHLT`), nächsten Schritt und Weg des Geldes. Die ersten drei Stände kommen unabhängig vom Zeitraum, sonst bliebe Älteres liegen.
- **Reihenfolge im Weg des Geldes** (Wunsch Torsten, 30.12.2026): bei der Zahlung gebucht (Geldtransit 1360) → *In FI gebucht* vor *Auf dem Vereinskonto*; mit der Auszahlung gebucht (Theke) → danach.
- **Klärfälle von Hand** (Migration 283, `tco.su_klaerung`; POST `/zahlung/klaerung/zuordnen|erledigen|zuruecknehmen`, Recht `tco.onlinezahlung:admin`): Kartenzahlung einem Thekenbeleg gleichen Betrags zuordnen (Vorschlag bis 14 Tage) oder mit Grund abhaken (Abgleich `ERLEDIGT`). Gebucht wird nichts, beides ist zurücknehmbar. Online-Klärungsfälle laufen weiter über `verbuchen` und `geklaert`.
- **Kontakt der Person** (Wunsch Torsten, 31.12.2026; `zahlung/kontakt.ts`, `web/zahlung/KontaktBlock.tsx`): Der Vorgang trägt `adrnr` (aus Online-Zahlung, Vorkasse oder Thekenbeleg), GET `/zahlung/kontakt/:adrnr` liefert die Daten nur mit `tco.mitglieder:display` bzw. bei Hallenkunden `tco.halle:display`. Ändern läuft über die vorhandenen Dialoge und Endpunkte (`KopfDialog` mit Sperre, `AnschriftDialog`), WhatsApp über `whatsappOeffnen`, E-Mail über das E-Mail-Programm (`mailto`). Alternative war ein eigener Dialog; der Block spart am Handy einen Schritt. Die Anmelde-Adresse (`core.users.email`) bleibt unverändert.
- **Auswertung** (`modules/tco/web/zahlung/Auswertung.tsx`): dieselben Daten wie vorher, dazu `gruppe=halle|theke|sonstige`, Summen je Gruppe und SumUp-Gebühr je Jahr. Entfallen: Wochentage, Kachel Zuordnungsquote (steht als „Mit Beleg“ je Jahr).
- **Rechte** unverändert: Reiter *Zahlungen* `:display`, Reiter *Auswertung* `:auswertung`; der Menüeintrag erscheint mit einem von beiden.
- **Umschalter** `zahlung.ansicht` je Benutzer (`neu` ist Vorgabe, `bisher` zeigt `Zahlungen.tsx` und `Zahlungsauswertung.tsx`). Alte Verweise (`?tab=vorkasse`, `?tab=online&stand=KLAEREN`, `?von&bis&abgleich`, `/tco/zahlungsauswertung`) führen zur passenden Stelle (`linkUebersetzen` in `regeln.ts`).
- **Geschwindigkeit:** Der Abgleich läuft über alle Jahre. `tagBerlin` nutzt deshalb einen gemeinsamen Formatierer (gemessen mit rund 3.000 Zeilen: 1,0 s → 0,08 s).
- Tests: `server/test/tco_zahlung_vorgaenge.test.ts`, API in `tco_zahlung.test.ts`, Browser `e2e/tests/onlinezahlungen.spec.ts`. Nicht gegen das echte SumUp-Konto geprüft.

## Daten, Abgleich und bisherige Ansicht

Seit 18.12.2026 (bis 29.12.2026 App **Finanzen → Zahlungen**; Migration `225_sumup_transaktionen.sql`, Code `modules/tco/server/zahlung/uebersicht.ts`, `modules/tco/web/zahlung/Zahlungen.tsx`; Handbuch `modules/tco/anwenderhandbuch/zahlungen.md`).

**Wofür:** alle Karten- und Online-Zahlungen in einer Tabelle, abgeglichen mit den Belegen im Portal – für den Kassenwart, um Kartenzahlungen der Theke und Online-Zahlungen gegen SumUp zu prüfen.

**Reiter** (27.12.2026, Wunsch Torsten: raus aus den Einstellungen): *Alle Zahlungen*, *Vorkasse Halle* (`?tab=vorkasse`) und *Online-Zahlungen* (`?tab=online`, `&stand=` filtert) – `modules/tco/web/zahlung/OnlineListen.tsx`, Endpunkte `/zahlung/vorkasse` und `/zahlung/liste` unverändert. Das Einstellungskapitel braucht jetzt `tco.onlinezahlung:admin`. Den Stand einer Vorkasse zeigt auch der Dialog der Buchung in der Platzverwaltung (`platz/details.ts`, Feld `vorkasse`).

**Daten:**
- `tco.su_transaktionen` – Transaktionen des SumUp-Kontos (GET `/v2.1/merchants/{code}/transactions/history`, seitenweise, höchstens 20 Seiten à 100 je Abruf). Upsert über die SumUp-Kennung; Stand, Betrag oder Art geändert → `geaendert_am`. Keine Kartennummern.
- `tco.su_abholung` – letzte Abholung (Zeit, wer, Ergebnis).
- `tco.su_auszahlungen` – Auszahlungen mit Gebühr je Transaktion (Payouts-API, Migration 234), mit den Transaktionen abgeholt; die App zeigt je Zahlung **Gebühr**, **Netto**, **Ausgezahlt** und oben die Summe **SumUp-Gebühren** (`gebuehrenErgaenzen`). Fehlt dem Schlüssel `payouts.read`, nennt die Meldung den Grund.
- Job **SumUp-Zahlungen abholen** (`tco.sumup.abholen`, stündlich): ab der jüngsten gespeicherten Transaktion minus 3 Tage, beim ersten Lauf 90 Tage; ohne SumUp-Zugang nichts.
- Knopf **Von SumUp abholen** (POST `/zahlung/alle/abholen`): gewählter Zeitraum (±1 Tag UTC).

**Abgleich** (`abgleichen()`, rein): (1) Transaktionscode = `oz_zahlungen.transaktion` → zugeordnet; (2) erfolgreiche Terminalzahlung ↔ Thekenbeleg (`vz_belege`, Zahlart KARTE, bezahlt) gleicher Betrag (ohne Gutscheinanteil) am selben Kalendertag in Deutschland, je Beleg einmal, früheste zuerst; (2a, 20.12.2026) Terminalzahlung ohne Beleg vor dem ersten bezahlten Thekenbeleg Karte (`thekeAbLesen`, Parameter `terminalBis`): *Kartenterminal Clubheim* (`TERMINAL`, Zweck Theke, nicht zu klären) – bis die Theke im Portal kassiert, läuft das Clubheim nur über das mobile Terminal; (3) Rest: *nur bei SumUp* bzw. Thekenbeleg Karte ohne Gegenstück *nur im Portal*. PayPal-Online-Zahlungen: *vom Anbieter bestätigt* (PayPal wird nicht abgefragt). Theke-PayPal und alles ohne SumUp: *nicht geprüft*. (4, 29.12.2026) Bezahlte Online-Zahlung mit offenem Klärungsfall (`klaerung` gesetzt, `geklaert_am` leer): *bezahlt – zu klären* (`KLAEREN`) statt *zugeordnet*; zählt als Eingang und unter „Zu klären“. (5, 29.12.2026) Terminalzahlung *nur bei SumUp* und Thekenbeleg *nur im Portal* mit gleichem Betrag und höchstens 3 Tagen Abstand (`doppelteMarkieren`): beide bleiben zu klären, der Beleg bekommt `doppelt` und zählt in `summen()` und `auswerten()` nicht mit.

**Datenstand:** vor dem ersten Kalendertag mit gespeicherter SumUp-Transaktion (`sumupAbLesen`) wird nicht gegen SumUp abgeglichen (`abgleichenAb`): Thekenbelege und Online-Zahlungen dort sind *nicht geprüft* statt *nur im Portal*; Online-Zahlungen mit gespeichertem Transaktionscode werden trotzdem zugeordnet. Die App zeigt dazu einen Hinweis mit dem Tag. Aufruf mit `?von&bis&quelle&abgleich` setzt Zeitraum und Filter vor (Absprung aus der Zahlungsauswertung).

**Zahlungsauswertung** (bis 29.12.2026 eigene App; Code `modules/tco/server/zahlung/auswertung.ts`, `modules/tco/web/zahlung/Zahlungsauswertung.tsx`): Infosystem über mehrere Jahre auf denselben gespeicherten Daten, ohne Abruf bei SumUp (der bleibt auf ein Jahr begrenzt). GET `/api/m/tco/zahlung/auswertung?von&bis&quelle` (Jahre, höchstens 15; ohne Angabe die letzten fünf Jahre mit Daten). `auswerten()` (rein) liefert Kacheln (Eingang netto, letztes Jahr bis heute gegen Vorjahr zum gleichen Tag, Zahlungen, Erstattet, Zuordnungsquote = zugeordnet/bestätigt durch geprüfte Zahlungen, Zu klären), Jahre mit Quellen und SumUp-Datenstand (vollständig/teilweise/keine), Monate mit Vorjahresmonat, Zweck (`Zeile.zweck`: Ziel der Online-Zahlung, Theke, ohne Beleg) und Weg je Jahr, Wochentage. Klick auf Jahr/Monat/Zu klären öffnet „Zahlungen“ mit Zeitraum und Filter (nur mit `tco.onlinezahlung:display`). Recht `tco.onlinezahlung:auswertung` (Zahlungsauswertung ansehen), Migration `226_zahlungsauswertung_recht.sql` gibt es allen Rollen mit `tco.onlinezahlung:display`.

**Rechte:** `tco.onlinezahlung:display` (Online-Zahlungen ansehen) – lesen, abholen, CSV.

**Endpunkte:** GET `/api/m/tco/zahlung/alle?von&bis`, GET `…/alle.csv`, POST `…/alle/abholen` {von, bis}, GET `…/auswertung?von&bis&quelle`. Der frühere Live-Abruf `/zahlung/sumup/transaktionen` (PR 835) und der Abschnitt im Kapitel Online-Zahlung sind darin aufgegangen.

**Nicht enthalten:** Bargeld (Theke: Kasse zählen) und Banküberweisungen (FI-Bankimport). SumUp-Auszahlungen bucht weiter der Bankimport; Kartenzahlungen am Leser bucht das Abholen am Zahltag (`fi/kartenleser.ts`).

Tests: `server/test/tco_zahlung.test.ts` (Abholen seitenweise, Speichern, Standänderung, Abgleich mit Portal-Zahlung und Thekenbeleg, CSV, fremde Folgeseite, Zahlungsauswertung mit Rechten und Grenzen), `server/test/tco_zahlung_auswertung.test.ts` (Auswertung und Abgleich mit Datenstand ohne Datenbank).

**Summen nach Zweck** (20.12.2026, `summen()`): *Halle* = Hallenrechnung + Vorkasse (Erlös 8003), *Theke* = Theke-Belege + SumUp ohne Portal-Beleg (Kartenleser, 8005), *Sonstige* = Teilnahmegebühren und Gutschein-Käufe – so, wie der Bankimport die Sammelgutschrift aufteilt. Kopfzeile: „davon Halle“, „davon Theke“, „davon Sonstige“ (nur wenn vorhanden).
