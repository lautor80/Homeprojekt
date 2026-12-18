# Theke als Kasse (18.12.2026)

Anlass: Vergleich der Theke mit orderbird und nutriXpos (Claude Doc „Theke im Vergleich mit orderbird und nutriXpos“). Entscheidung Torsten 18.12.2026: Thekendienst (Ehrenamt) kassiert, Gäste zahlen künftig fast nur noch unbar (etwa 50 € bar im Monat), SumUp-Leser vorhanden, Gutscheine sollen an der Theke gelten.

## Gebaut

| Funktion | Wo |
| --- | --- |
| **Häufig**: Reiter vorne mit den 8 meistgebuchten Produkten der letzten 60 Tage (ab 3 Produkten) | `haeufigeProdukte` (logik.ts), `GET /verzehr/preisliste` → `haeufig`, `Preiswahl.tsx` (auch Mein Verzehr) |
| Tipp auf die Produktkachel = +1 | `Preiswahl.tsx` |
| **Sofort kassieren** (Laufkundschaft): Beleg anlegen und Kassieren-Dialog gleich öffnen; ohne Namen „Laufkundschaft“ | `Theke.tsx` (`sofortKassieren`), Server unverändert |
| **Rückgeld**: „Gegeben“ mit Schnellknöpfen (passend, nächste Scheine) | `KasseDialog` in `Theke.tsx`, nur Anzeige |
| **Gutschein einlösen** beim Kassieren | siehe docs/tco/gutscheine.md |
| **Rückfrage** vor Storno einer Position und eines Belegs (Beleg mit Grund) | `ConfirmDialog` in `Theke.tsx` |
| **Kasse zählen** (Kassenbericht der offenen Ladenkasse) | Tabelle `tco.vz_kassenbericht` (Migration 224), `kassenstand`/`kassenberichtSpeichern`, `GET/POST /verzehr/theke/kasse`, `GET /verzehr/kassenberichte` (Verzehrbuch-Recht) |

Kassenbericht: Wechselgeld = gezählt minus Abgabe des letzten Berichts (änderbar). Bareinnahmen = Gastbelege mit Zahlart BAR (abzüglich Gutscheinanteil), die noch in keinem Bericht stehen (`belege text[]`, max. 31 Tage zurück). Differenz = gezählt − (Wechselgeld + Einnahmen); ab 1 Cent ist eine Bemerkung Pflicht.

## Kartenzahlung am SumUp Solo (18.12.2026, Torsten hat einen Solo)

- SumUp Cloud API: koppeln `POST /v0.1/merchants/{code}/readers {pairing_code, name}`, kassieren `POST …/readers/{id}/checkout {total_amount: {value (Cent), currency}}` → `data.client_transaction_id`, Stand `GET /v2.1/merchants/{code}/transactions?client_transaction_id=…` (404 = noch keine Transaktion), abbrechen `POST …/readers/{id}/terminate`. Adapter `sumupLeser` in `zahlung/anbieter.ts`, Zugang aus der Verbindung `tco.sumup` (API-Schlüssel braucht die Rechte für Readers und Transaktionen).
- Migration 225: `vz_cfg.sumup_leser`/`sumup_leser_name`, Tabelle `tco.vz_kartenzahlung` (je Versuch: Betrag = Beleg minus Gutschein, Status OFFEN/BEZAHLT/FEHLGESCHLAGEN/ABGEBROCHEN, Gutschein-Code nur bis zum Abschluss).
- Logik `verzehr/karte.ts`: Die Theke fragt alle 2 s `GET /verzehr/theke/karte/:id`; bei „SUCCESSFUL“ kassiert der Server den Beleg (Zahlart KARTE, ggf. Gutschein, „SumUp <Code>“ in der Bemerkung). Kein Webhook nötig. Abweichender Betrag oder schon kassierter Beleg → Hinweis an der Kartenzahlung.
- Koppeln/Entkoppeln: Verzehrbuch → Preisliste → Einstellungen Verzehr (`/verzehr/leser`, Recht Verzehr verwalten).
- Nicht gegen echtes SumUp getestet (Attrappe in `server/test/tco_theke_karte.test.ts`).

## Offen
- **Kassensicherungsverordnung**: Bei Barverkäufen an Gäste kann die Theke als elektronisches Aufzeichnungssystem gelten (TSE-Pflicht). Empfehlung: mit dem Steuerberater klären; bei ~50 € bar im Monat ggf. Bargeld nur über die offene Ladenkasse mit Kassenbericht. Nicht gebaut.
- Kassenberichte im Verzehrbuch anzeigen (Route vorhanden, Oberfläche nicht).
