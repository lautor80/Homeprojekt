# Clubhaus: neue Ansicht

Torsten, 24.12.2026: „also umsetzen“ – das Konzept [clubhaus-neue-ansicht-konzept.md](clubhaus-neue-ansicht-konzept.md) als umschaltbare Ansicht neben der bisherigen Clubhausabrechnung, ergänzend, nicht ersetzend.

- **Umschalter:** Knopf im Kopf (`ClubhausAnsichtKnopf`), persönliche Einstellung `clubhaus.ansicht` (`bisher` | `neu`, Vorgabe `bisher`). `Clubhaus` wählt zwischen `ClubhausBisher` (unverändert bis auf den Knopf) und `ClubhausNeu` (`modules/tco/web/clubhaus/neu/`).
- **Reiter** (über die Adresse `?reiter=`): **Monat** (`Monat.tsx`), **Geldeingang** (`Geldeingang.tsx`), **Einkauf** (`Einkauf.tsx`), **Verzehr der Mitglieder** (das Verzehrbuch eingebettet, nur mit `tco.verzehr:display`), **Auswertung** (Einnahmen und offene Posten mit eigener Jahresauswahl, Getränkeabsatz – die bisherigen Bausteine). Typen und Regeln ohne Oberfläche in `neu/typen.ts`.
- **Aufgabenleiste:** Kartenzahlungen zu klären (letzte 60 Tage), Getränkerechnungen zu prüfen, Kassenabgaben zu bestätigen.

## Rechenregel

**Geändert am 31.12.2026:** Kartenzahlungen zählen am **Zahltag**. Torsten wählte „Schon am Zahltag“, damit alle SumUp-Zahlungen über 1360 laufen und 8005 und Abrechnung immer übereinstimmen. Gebucht wird 1360 an 8005 (`fi/kartenleser.ts`, siehe [online-zahlung.md](online-zahlung.md)). Weiter gilt: Einzahlungen sind die FI-Buchungen auf dem Konto „Einzahlungen“ im Buchungsmonat. `IST_KARTE` (`clubhaus/geldeingang.ts`) erkennt den Kartenanteil: einzeln eingebuchte oder erstattete Kartenzahlungen und ältere, direkt auf 8005 gebuchte Auszahlungen. Die Anzeige folgt derselben Regel (`kartenLesen`): eingebuchte Zahlungen am Zahltag, vor der Umstellung ausgezahlte am Tag der Auszahlung.

Der folgende Stand vom 24.12.2026 gilt nur noch für Auszahlungen vor der Umstellung.

Torsten, 24.12.2026 (nach der Umsetzung): „Ich möchte den Umsatz erst sehen, wenn er von SumUp ausgezahlt wurde, bei der Kasse ist ja direkt gezahlt und von daher auch direkt wirksam.“ Damit entfällt die Zuordnung nach Zahlungstag (Stichtag, Verschieben, Fortschreibung; Migration 264 entfernt `ch_zahlungstag_ab`).

`modules/tco/server/clubhaus/geldeingang.ts`. Die Forderung rechnet wie bisher (`monatRechnen`). Einzahlungen sind die FI-Buchungen auf dem Konto „Einzahlungen“ im **Buchungsmonat**:

1. **Karte** zählt mit der gebuchten Sammelgutschrift. Eine Zahlung vom 30.01., die im Februar ausgezahlt wird, zählt im Februar. Frühere und abgelegte Monate ändern sich dadurch nicht mehr.
2. **Bar** zählt direkt mit der Buchung über die Kasse.
3. `einzahlungenJahr` liefert je Monat die Summe und den Kartenanteil; Forderungsliste, „Berechnen“, PDF, Startkachel und die neue Ansicht rechnen damit gleich.
4. **Verknüpfung:** Beim Buchen einer Bankgutschrift (`umsaetzeBuchen`) sucht `sumupVerknuepfen` (`fi/sumup-auszahlung.ts`) die gespeicherte SumUp-Auszahlung, deren Summe zum Bankbetrag passt (Auszahlungstag bis 7 Tage vor dem Bankdatum), und trägt den FI-Beleg ein (`tco.su_auszahlungen.internenr`, Migration 263). Fehlt sie – Gutschrift vor den Auszahlungsdaten oder vor Einführung der Verknüpfung gebucht –, holt `sumupNachverknuepfen` sie bei jedem Abholen von SumUp nach (Betrag auf dem Bankkonto, ohne Stornos). Ein Storno leert sie. Sie bestimmt nur den Kartenanteil und den Stand „gebucht“, nicht den Monat.
5. **Stornos zählen nicht:** `OHNE_STORNO` lässt stornierte Buchungen und ihre Stornos aus Summe, Bar-Anteil und Einzelliste. Vorher zählte eine stornierte Einzahlung doppelt – das betraf auch die bisherige Ansicht.

**Anzeige:** Monat und Geldeingang zeigen Kartenzahlungen nach dem Tag der Auszahlung (`kartenLesen` in `clubhaus/routes.ts`), nicht nach dem Tag der Zahlung. Was noch bei SumUp liegt, erscheint nicht als Umsatz. Klärfälle (SumUp und Theke passen nicht) stehen weiter nach dem Tag der Zahlung da, damit sie früh auffallen.

## Vortrag im neuen Jahr (01.01.2027)

Torsten: „Hier müsste doch der Anfangsbestand stehen richtig?“ Ohne gespeicherte Forderungsliste 2027 stand die Linie „Offene Posten“ in allen Monaten auf 0.

- `forderungenLesen`: Monate ohne gespeicherte Zeile tragen den offenen Posten davor weiter, am Jahresanfang den Vortrag (Endübertrag 13 des Vorjahres).
- `forderungBerechnen`: Gibt es für das Jahr noch keine Liste, aber eine des Vorjahres, wird immer ab Januar gerechnet. Vorher ging der Vortrag verloren, wenn die erste Getränkerechnung des Jahres erst im Februar oder später lag. Ohne Vorjahr beginnt die Liste weiter im gewählten Monat.
- Diagramm (`EinnahmenUndOffenePosten`, beide Ansichten): Punkt „Vortrag“ vor Januar; im laufenden Jahr endet die Linie beim aktuellen Monat, weil künftige Monate nur die vorausgerechnete Reinigung enthalten (wie in der Vereinsübersicht).

## Server

| Route | Zweck | Recht |
| --- | --- | --- |
| `GET /clubhaus/monat?jahr&monat` | Abrechnung mit der Wirtin, frisch gerechnet ab Januar (nichts wird gespeichert); Geldeingang getrennt nach Karte, bar (Gegenkonto ist ein Konto für manuelle Buchungen) und übrigen Buchungen; SumUp im Monat; Barkasse; Aufgabenzahlen | `tco.clubhaus:display`; SumUp-Teil nur mit `tco.onlinezahlung:display`, Barkasse nur mit `tco.verzehr:display` |
| `GET /clubhaus/geldeingang?jahr&monat` | im Monat ausgezahlte Kartenzahlungen der Theke und Klärfälle (Abgleich aus `zahlung/uebersicht.ts`) mit Auszahlungstag und FI-Beleg, Auszahlungen, Kassenabschlüsse, FI-Buchungen des Kontos | wie oben |
| `GET /clubhaus/einkauf?jahr` | Getränkerechnungen mit Verkaufswert, Prüfhinweis und Zahlstand aus FI (Buchung auf dem Wareneingangskonto mit demselben Paperless-Dokument) | `tco.clubhaus:display` |
| `GET /clubhaus/einkauf/paperless?jahr` | Lieferant je Rechnung (Korrespondent des verknüpften Dokuments) und Getränkebelege ohne Rechnung mit Grund; getrennt, weil Paperless gefragt wird | `tco.clubhaus:display` |

Der Rechnungsdialog (`RechnungDialog.tsx`) zeigt im Einkauf den ersten zugeordneten Beleg dauerhaft neben den Positionen (`vorschauDaneben`) und hat **Geprüft, nächste** (`onNaechste`): sichern und die nächste zu prüfende Rechnung öffnen.

## Gegenprüfung (24.12.2026)

Auf Wunsch von Torsten nach der Umsetzung von einem zweiten Agenten geprüft. Behoben: Teil-Neuberechnung verlor verschobene Anteile, Dezember-Zahlung mit Januar-Gutschrift fehlte im Vortrag (beides durch die Fortschreibung), stornierte Einzahlungen zählten doppelt, Rundungsrest im Buchungsmonat, mehrdeutiger Transaktionscode, fehlgeschlagene Auszahlungszeilen, „Geprüft, nächste“ bei Ladefehler. Die Funde zur Zuordnung nach Zahlungstag sind mit deren Wegfall gegenstandslos.

## Bekannte Grenzen

- **Monatsgrenze:** Es gilt das Datum der FI-Buchung. Wird am 31. ausgezahlt und am 1. gutgeschrieben, steht die Zahlung in der Anzeige im alten, in der Abrechnung im neuen Monat.
- **Verknüpfung erst mit dem nächsten Abholen:** Sind beim Buchen die Auszahlungsdaten von SumUp noch nicht abgeholt, bleibt der Beleg bis zum nächsten Lauf von „SumUp-Zahlungen abholen“ (stündlich) unverknüpft. Er zählt trotzdem im richtigen Monat, steht so lange aber unter „Übrige Buchungen“ statt unter „Karte“.
- **Kartenanteil:** Als Karte gilt die ganze Summe des Belegs auf dem Konto „Einzahlungen“ – auch ein Online-Ausgleich, falls das Verrechnungskonto SumUp fehlt.

- **Neu berechnen (31.12.2026, Wunsch Torsten):** Knopf im Kopf (Reiter Monat und Geldeingang, `tco.clubhaus:edit`) schreibt `tco.forderungen` des angezeigten Jahres ab Januar neu (`POST /clubhaus/berechnen`). Weicht das Vorjahr von FI ab (`vorjahrFehlt`), berechnet der Knopf im Hinweis Vorjahr und Jahr nacheinander.
- **Belege öffnen (31.12.2026, Wunsch Torsten):** Paperless-Nummern sind Links (`BelegLinks.tsx`) und öffnen den `PdfDialog` über `GET /clubhaus/belege/:doknr/pdf`: abgelegte Abrechnung (Monat), Belege der FI-Buchungen (Geldeingang, `buchungen[].belege` aus `tco.fipapermap`), Rechnungen und nicht angelegte Belege (Einkauf).
- **Belege ohne Positionen (31.12.2026):** Auf Wareneingang gebuchte Belege ohne JSON standen in keiner Liste, der Einkauf fehlte unbemerkt in der Forderung. `ohnePositionen` (`logik.ts`) nimmt sie in „Getränkebelege ohne Rechnung“ auf, außer die Buchung hat schon einen Beleg mit Getränkerechnung. Bei mehreren Belegen je Buchung zählt nur der mit dem Betrag des Wareneingangs.

## Bewusst nicht umgesetzt

- **Klärfälle erledigen** im Geldeingang: Die Zeilen führen zur Theke, ins Verzehrbuch und in die App Zahlungen; eigene Aktionen (Thekenbeleg nachtragen, „Kein Thekenumsatz“) gibt es noch nicht.
- **Kassenabgabe in FI buchen:** nicht entschieden. „Erhalten“ bestätigt wie bisher nur.
- **Eine Tabelle statt zwei** im Rechnungsdialog: Belegzeilen und Positionen bleiben getrennt.
- **Job einplanen:** `tco.clubhaus.belege` bleibt nach der Installation ausgeplant (bestehende Portale ändern ihren Plan ohnehin nicht); einplanen unter *Administration → System → Jobs*.
- **Menü:** Clubhausabrechnung und Verzehrbuch bleiben eigene Einträge, bis die neue Ansicht abgenommen ist. Getränke und Preise bleiben in der bisherigen Ansicht erreichbar.
- **Erlöskonto des Verzehrs:** unverändert; ist es das Konto „Einzahlungen“, zählen Sammelabrechnungen dort wie bisher mit.

Tests: `server/test/tco_clubhaus_neu.test.ts`, `e2e/tests/clubhaus-neu.spec.ts`.
