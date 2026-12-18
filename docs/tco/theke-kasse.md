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

## Offen

- **Kartenzahlung über das SumUp-Terminal direkt aus dem Beleg** (Betrag ans Gerät, Zahlung kommt zurück): nur mit SumUp Solo (Cloud API „Readers“), nicht mit SumUp Air. Wartet auf das Gerätemodell.
- **Kassensicherungsverordnung**: Bei Barverkäufen an Gäste kann die Theke als elektronisches Aufzeichnungssystem gelten (TSE-Pflicht). Empfehlung: mit dem Steuerberater klären; bei ~50 € bar im Monat ggf. Bargeld nur über die offene Ladenkasse mit Kassenbericht. Nicht gebaut.
- Kassenberichte im Verzehrbuch anzeigen (Route vorhanden, Oberfläche nicht).
