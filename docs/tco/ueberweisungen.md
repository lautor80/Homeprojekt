# Überweisungen mit Vier-Augen-Freigabe

Seit 22.12.2026. App **Finanzen → Überweisungen** (`/tco/ueberweisungen`). Rechte `tco.ueberweisung:display`,
`tco.ueberweisung:edit` (erfassen, stornieren, Bankdatei, Ausführung bestätigen) und `tco.ueberweisung:freigeben`.

## Ablauf

1. **Erfassen** – von Hand oder aus einem freigegebenen, unbezahlten Zeitnachweis Jugendtraining (`quelle = JT:<adrnr>:<monat>`,
   eindeutig solange nicht abgelehnt/storniert). IBAN wird geprüft; Pauschalen brauchen die Person (`adrnr`).
2. **Freigeben** – nur durch eine zweite Person (`erfasst_von ≠ Freigeber`, API-Schlüssel nie). Ablehnen mit Grund.
3. **Bankdatei** – alle freigegebenen Überweisungen als SEPA-Sammelüberweisung **pain.001.001.09** (DFÜ-Abkommen Anlage 3) vom
   Vereinskonto (`tco.verein.iban/bic`), End-to-End-Referenz `TCO-UEB-<id>`; Status `IN_DATEI`. Verwerfen setzt zurück.
4. **Ausführung bestätigen** – Status `AUSGEFUEHRT`, Tag der Zahlung; Art UL/EA → Eintrag in `tco.pauschale_zahlung`
   (zählt zur Pauschale); Zeitnachweise werden über `POST /jt/nachweis/bezahlt` mit den Rechten des Aufrufers als bezahlt
   gekennzeichnet (Nachweis-PDF, Paperless) – fehlt das Recht, kommt ein Hinweis.

## Schutz

- IBAN/BIC wie alle Bankdaten von Personen nur mit `tco.bankdaten:display` im Klartext (Liste, Vorschläge, Änderungsbelege);
  die XML-Datei nur mit diesem Recht. Maskiert zurückgeschickte Werte bleiben unverändert.
- Änderungsbelege `UEBERWEISUNG` (Erfassung, Freigabe, Ablehnung, Storno mit Grund) und `UEBERWEISUNG_LAUF` (ohne XML).
- Arbeitsvorrat: fremde Überweisungen zur Freigabe (mit Unterpunkten), freigegebene ohne Datei, unbestätigte Bankdateien.

## Technik

`server/src/lib/sepa.ts` (`pain001`), Migration `247_ueberweisung.sql`, `modules/tco/server/ueberweisung/`, Oberfläche
`modules/tco/web/ueberweisung/Ueberweisungen.tsx`, Test `server/test/tco_ueberweisung.test.ts`, Handbuch `ueberweisungen.md`.

Offen: Erstattungsbelege aus dem Dokumenten-Upload („Überweisung an Einreicher“) direkt übernehmen; Betragsgrenzen je Ressort
(Issue 687) als Freigabestufe.
