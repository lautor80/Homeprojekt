# Zahlungen (SumUp, PayPal, Theke)

fertig (App **Finanzen → Zahlungen**, `/tco/zahlungen`; Migration `225_sumup_transaktionen.sql`, Code `modules/tco/server/zahlung/uebersicht.ts`, `modules/tco/web/zahlung/Zahlungen.tsx`; Handbuch `modules/tco/anwenderhandbuch/zahlungen.md`).

**Wofür:** alle Karten- und Online-Zahlungen in einer Tabelle, abgeglichen mit den Belegen im Portal – für den Kassenwart, um Kartenzahlungen der Theke und Online-Zahlungen gegen SumUp zu prüfen.

**Daten:**
- `tco.su_transaktionen` – Transaktionen des SumUp-Kontos (GET `/v2.1/merchants/{code}/transactions/history`, seitenweise, höchstens 20 Seiten à 100 je Abruf). Upsert über die SumUp-Kennung; Stand, Betrag oder Art geändert → `geaendert_am`. Keine Kartennummern.
- `tco.su_abholung` – letzte Abholung (Zeit, wer, Ergebnis).
- Job **SumUp-Zahlungen abholen** (`tco.sumup.abholen`, stündlich): ab der jüngsten gespeicherten Transaktion minus 3 Tage, beim ersten Lauf 90 Tage; ohne SumUp-Zugang nichts.
- Knopf **Von SumUp abholen** (POST `/zahlung/alle/abholen`): gewählter Zeitraum (±1 Tag UTC).

**Abgleich** (`abgleichen()`, rein): (1) Transaktionscode = `oz_zahlungen.transaktion` → zugeordnet; (2) erfolgreiche Terminalzahlung ↔ Thekenbeleg (`vz_belege`, Zahlart KARTE, bezahlt) gleicher Betrag (ohne Gutscheinanteil) am selben Kalendertag in Deutschland, je Beleg einmal, früheste zuerst; (3) Rest: *nur bei SumUp* bzw. Thekenbeleg Karte ohne Gegenstück *nur im Portal*. PayPal-Online-Zahlungen: *vom Anbieter bestätigt* (PayPal wird nicht abgefragt). Theke-PayPal und alles ohne SumUp: *nicht geprüft*.

**Rechte:** `tco.onlinezahlung:display` (Online-Zahlungen ansehen) – lesen, abholen, CSV.

**Endpunkte:** GET `/api/m/tco/zahlung/alle?von&bis`, GET `…/alle.csv`, POST `…/alle/abholen` {von, bis}. Der frühere Live-Abruf `/zahlung/sumup/transaktionen` (PR 835) und der Abschnitt im Kapitel Online-Zahlung sind darin aufgegangen.

**Nicht enthalten:** Bargeld (Theke: Kasse zählen) und Banküberweisungen (FI-Bankimport). SumUp-Auszahlungen bucht weiter der Bankimport.

Tests: `server/test/tco_zahlung.test.ts` (Abholen seitenweise, Speichern, Standänderung, Abgleich mit Portal-Zahlung und Thekenbeleg, CSV, fremde Folgeseite).
