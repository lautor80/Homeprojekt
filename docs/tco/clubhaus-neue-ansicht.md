# Clubhaus: neue Ansicht

Torsten, 24.12.2026: „also umsetzen“ – das Konzept [clubhaus-neue-ansicht-konzept.md](clubhaus-neue-ansicht-konzept.md) als umschaltbare Ansicht neben der bisherigen Clubhausabrechnung, ergänzend, nicht ersetzend.

- **Umschalter:** Knopf im Kopf (`ClubhausAnsichtKnopf`), persönliche Einstellung `clubhaus.ansicht` (`bisher` | `neu`, Vorgabe `bisher`). `Clubhaus` wählt zwischen `ClubhausBisher` (unverändert bis auf den Knopf) und `ClubhausNeu` (`modules/tco/web/clubhaus/neu/`).
- **Reiter** (über die Adresse `?reiter=`): **Monat** (`Monat.tsx`), **Geldeingang** (`Geldeingang.tsx`), **Einkauf** (`Einkauf.tsx`), **Verzehr der Mitglieder** (das Verzehrbuch eingebettet, nur mit `tco.verzehr:display`), **Auswertung** (Einnahmen und offene Posten, Getränkeabsatz – die bisherigen Bausteine). Typen und Regeln ohne Oberfläche in `neu/typen.ts`.
- **Aufgabenleiste:** Kartenzahlungen zu klären (letzte 60 Tage), Getränkerechnungen zu prüfen, Kassenabgaben zu bestätigen.

## Rechenregel

`modules/tco/server/clubhaus/geldeingang.ts`. Die Forderung rechnet wie bisher (`monatRechnen`). Einzahlungen sind weiter die FI-Buchungen auf dem Konto „Einzahlungen“. Neu ist nur der Monat einer Kartenzahlung:

1. Beim Buchen einer Bankgutschrift (`umsaetzeBuchen`) sucht `sumupVerknuepfen` (`fi/sumup-auszahlung.ts`) die gespeicherte SumUp-Auszahlung, deren Summe wie in der Vorbelegung zum Bankbetrag passt (Auszahlungstag bis 7 Tage vor dem Bankdatum), und trägt den FI-Beleg ein (`tco.su_auszahlungen.internenr`, Migration 262). Ein Storno leert die Verknüpfung (`sumupVerknuepfungLoesen`).
2. `kartenTeile` liest je verknüpftem FI-Beleg dessen Summe auf dem Konto „Einzahlungen“ und die Kartenzahlungen der Auszahlung, die keine Online-Zahlung sind, mit ihrem Zahlungstag (deutsche Zeit).
3. `verschieben` (rein) verteilt den FI-Betrag im Verhältnis der Zahlungen auf die Monate der Zahlungstage. Zahlungen vor dem Stichtag, im Buchungsmonat oder ohne bekannten Tag bleiben im Buchungsmonat.
4. `einzahlungenJahr` liefert je Monat die Summe und den Kartenanteil; `einzahlungenJeMonat` (`logik.ts`) nutzt sie – damit rechnen Forderungsliste, „Berechnen“, PDF, Startkachel und die neue Ansicht gleich.

**Stichtag:** `tco.verein.ch_zahlungstag_ab` (JJJJ-MM, Vorgabe `2027-01`), Pflege unter *Einstellungen → Clubhaus und Verzehr → Clubhaus*. Leer = immer Buchungsmonat. Monate davor und Gutschriften ohne Verknüpfung (vor der Umstellung gebucht, Ersatzregel ohne Auszahlungsdaten) ändern sich nicht.

## Server

| Route | Zweck | Recht |
| --- | --- | --- |
| `GET /clubhaus/monat?jahr&monat` | Abrechnung mit der Wirtin, frisch gerechnet ab Januar (nichts wird gespeichert); Geldeingang getrennt nach Karte, bar (Gegenkonto ist ein Konto für manuelle Buchungen) und übrigen Buchungen; SumUp im Monat; Barkasse; Aufgabenzahlen | `tco.clubhaus:display`; SumUp-Teil nur mit `tco.onlinezahlung:display`, Barkasse nur mit `tco.verzehr:display` |
| `GET /clubhaus/geldeingang?jahr&monat` | Kartenzahlungen der Theke (Abgleich aus `zahlung/uebersicht.ts`) mit Auszahlungstag und FI-Beleg, Auszahlungen, Kassenabschlüsse, FI-Buchungen des Kontos | wie oben |
| `GET /clubhaus/einkauf?jahr` | Getränkerechnungen mit Verkaufswert, Prüfhinweis und Zahlstand aus FI (Buchung auf dem Wareneingangskonto mit demselben Paperless-Dokument) | `tco.clubhaus:display` |
| `GET /clubhaus/einkauf/paperless?jahr` | Lieferant je Rechnung (Korrespondent des verknüpften Dokuments) und Getränkebelege ohne Rechnung mit Grund; getrennt, weil Paperless gefragt wird | `tco.clubhaus:display` |
| `PUT /clubhaus/cfg` | zusätzlich `zahlungstag_ab` (nicht mitgegeben = unverändert) | `tco.clubhaus:edit` |

Der Rechnungsdialog (`RechnungDialog.tsx`) zeigt im Einkauf den ersten zugeordneten Beleg dauerhaft neben den Positionen (`vorschauDaneben`) und hat **Geprüft, nächste** (`onNaechste`): sichern und die nächste zu prüfende Rechnung öffnen.

## Bewusst nicht umgesetzt

- **Klärfälle erledigen** im Geldeingang: Die Zeilen führen zur Theke, ins Verzehrbuch und in die App Zahlungen; eigene Aktionen (Thekenbeleg nachtragen, „Kein Thekenumsatz“) gibt es noch nicht.
- **Kassenabgabe in FI buchen:** nicht entschieden. „Erhalten“ bestätigt wie bisher nur.
- **Eine Tabelle statt zwei** im Rechnungsdialog: Belegzeilen und Positionen bleiben getrennt.
- **Job einplanen:** `tco.clubhaus.belege` bleibt nach der Installation ausgeplant (bestehende Portale ändern ihren Plan ohnehin nicht); einplanen unter *Administration → System → Jobs*.
- **Menü:** Clubhausabrechnung und Verzehrbuch bleiben eigene Einträge, bis die neue Ansicht abgenommen ist. Getränke und Preise bleiben in der bisherigen Ansicht erreichbar.
- **Erlöskonto des Verzehrs:** unverändert; ist es das Konto „Einzahlungen“, zählen Sammelabrechnungen dort wie bisher mit.

Tests: `server/test/tco_clubhaus_neu.test.ts`, `e2e/tests/clubhaus-neu.spec.ts`.
