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

## Theke wie ein Kassensystem (18.12.2026, Mockup `Konzepte/theke-produkte/`)

Torsten wollte Bilder zu Produkten, Speisen verkaufen und Gruppierungen „wie in einem etablierten System“ sowie einen Kassensturz.

- Migration 226: `tco.vz_gruppe` (Anzeigegruppen mit Symbol/Reihenfolge; je Rubrik eine Standardgruppe `rubrik` G/S/X, nicht löschbar), `tco.vz_artikel` (je Produktschlüssel: Gruppe, Reihenfolge, ausverkauft, theke, mein_verzehr – unabhängig von der Preisversion in `tco.produkte`), `tco.vz_artikel_bild` (Vorschau-Bild, ohne Audit), `tco.vz_auswahl`/`vz_auswahl_option`/`vz_artikel_auswahl` (Beilage/Extras mit Regel pflicht/mehrfach und Aufpreis), `vz_posten.zusatz`, `vz_kassenbericht.art` (ABSCHLUSS/ZWISCHEN), `stueckelung`, `zahlarten`, `bestaetigt_von/_am`.
- Gruppen sind nur Anzeige; die Rubrik (Schlüsselbereich 100/200/300) bleibt die Grundlage für Buchhaltung und Abrechnung.
- Optionen: `verzehr/artikel.ts` `optionenPruefen` (Pflicht, höchstens eine, fremde Optionen abgelehnt). Position: `text` = Produkt, `zusatz` = Optionen, Preis inkl. Aufpreis; Anzeigen lesen `text (zusatz)`, Kennzahlen gruppieren nach dem Produkttext.
- Warenkorb im Browser: Schlüssel `Produkt|Option,Option` (typen.ts `korbSchluessel`), je Variante eine Zeile.
- Bilder: Browser verkleinert auf 400 px (JPEG) und schickt eine data-URL (`PUT /verzehr/artikel/:key/bild`, max. 400 kB); aus Immich holt der Server die Miniatur (`POST …/bild/immich`) und speichert sie, die ID bleibt vermerkt. Abruf `GET /verzehr/bild/:key?v=<stand>` (Cache 7 Tage). Die Immich-Auswahl ist jetzt auch mit *Verzehr verwalten* offen.
- Ausverkauft darf der Thekendienst umschalten (`POST /verzehr/artikel/:key/ausverkauft`), sonstige Pflege nur *Verzehr verwalten*.
- Kassensturz: Zwischensturz zählt nur (keine Abgabe, Belege bleiben offen, Wechselgeld unverändert); Abschluss nimmt alle bis dahin bezahlten Gastbelege (alle Zahlarten) in `belege`, das Soll je Zahlart (`bar`, `karte_leser` = mit bestätigter `vz_kartenzahlung`, `karte_vermerkt`, `paypal`, `gutschein`) wird gespeichert. Zählliste muss zur Summe passen. Der Kassenwart bestätigt die Abgabe (`POST /verzehr/kassenberichte/:id/bestaetigen`), Verzehrbuch-Reiter **Kassenberichte** mit CSV.
- Pflege-Oberfläche: `web/verzehr/Sortiment.tsx` (Sicht „Speisen und Gästepreise“ in Produkte und Preise), Kacheln `Preiswahl.tsx`, Kassensturz in `Theke.tsx`, `Kassenberichte.tsx`.
- Test: `server/test/tco_theke_produkte.test.ts`.

## Offen
- **Kassensicherungsverordnung**: Bei Barverkäufen an Gäste kann die Theke als elektronisches Aufzeichnungssystem gelten (TSE-Pflicht). Empfehlung: mit dem Steuerberater klären; bei ~50 € bar im Monat ggf. Bargeld nur über die offene Ladenkasse mit Kassenbericht. Nicht gebaut.
- Küchenbon (Speisen als Bon an die Küche) – bewusst nicht gebaut (Torsten 18.12.: „Alles außer Küchenbon“).
- Buchung der Abgabe in der FI (Kasse an Bank) – nicht gebaut, Bestätigung nur als Haken im Kassenbericht.
