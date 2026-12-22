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

## Rechte

`tco.zahlungslauf:display` · `:edit` (zusammenstellen, Datei, ausgeführt, Storno) · `:freigeben` · `:admin` (Einstellungen).

## Noch nicht gebaut (nächste Stufen)

- Eingangsrechnungen als Quelle, E-Rechnungen (XRechnung/ZUGFeRD) im Dokumenteneingang.
- Gutschrift-PDF für selbstständige Trainer, Jahreserklärung zur Pauschale.
- Abgleich der Sammelbuchung im Bankimport (heute: Positionen einzeln wie bisher).
- Schreibende MCP-Werkzeuge (Claude legt Läufe an) – mit OAuth und Rechten je Funktion.
