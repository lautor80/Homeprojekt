# Clubhaus: Alternativvorschlag (Konzept, 24.12.2026)

Stand: **umgesetzt am 24.12.2026 als umschaltbare Ansicht** – was gebaut ist und was noch fehlt: [clubhaus-neue-ansicht.md](clubhaus-neue-ansicht.md). Torsten, 24.12.2026: „Mach auch mal noch einen Alternativvorschlag für die Clubhausabrechnung. Betrachte auch die Zahlungen über SumUp. Fasse im Vorschlag Logiken und Apps zusammen, wo es Sinn macht.“ Die Entscheidungen vom selben Tag stehen im Abschnitt [Entscheidungen](#entscheidungen).

Entwurf (drei Bilder, Beispielzahlen): <https://claude.ai/artifact/4RjM8wdr77CR5jFQfbZ5ou>
Vorbild für das Vorgehen: [FI-Belege: neue Ansicht](fi-belege-neue-ansicht.md) – erst Entwurf, dann umschaltbare Ansicht neben der bisherigen.

## 1. Ausgangslage

### Apps rund ums Clubhaus

| App | Menü | Inhalt | Code |
| --- | --- | --- | --- |
| Clubhausabrechnung (`/tco/clubhaus`) | Clubhaus | Getränkerechnungen, Belegzuordnung, Forderungsliste je Monat, Getränkeabsatz, Getränke und Preise | `modules/tco/web/clubhaus`, `modules/tco/server/clubhaus` |
| Verzehrbuch (`/tco/verzehrbuch`) | Clubhaus | Positionen, Belege, Monatsabschluss der Mitglieder, Kassenberichte, Preisliste | `modules/tco/web/verzehr/Verzehrbuch.tsx`, `Kassenberichte.tsx` |
| Theke (`/tco/theke`) | Clubhaus | Kassieren, Anschreiben, Kartenzahlung am SumUp-Leser, Kasse zählen | `modules/tco/web/verzehr/Theke.tsx` |
| Mein Verzehr (`/tco/verzehr`) | Mein Bereich | Mitglied schreibt selbst an | `MeinVerzehr.tsx` |
| Zahlungen (`/tco/zahlungen`) | Finanzen | alle SumUp- und PayPal-Zahlungen, Abgleich mit Portal-Belegen | `modules/tco/server/zahlung/uebersicht.ts` |
| Zahlungsauswertung (`/tco/zahlungsauswertung`) | Finanzen | Karten- und Online-Zahlungen über mehrere Jahre | `modules/tco/server/zahlung/auswertung.ts` |
| Produkte und Preise (`/tco/produkte`) | Finanzen | alle Preise, auch Getränke und Speisen | – |

Beschreibungen: [clubhausabrechnung.md](clubhausabrechnung.md), [theke-kasse.md](theke-kasse.md), [zahlungen.md](zahlungen.md), [online-zahlung.md](online-zahlung.md).

### Rechenweg der Forderungsliste heute

`modules/tco/server/clubhaus/logik.ts` (`monatRechnen`, `forderungBerechnen`, `saldoAktuell`):

- **Forderung** des Monats = Verkaufswert der im Monat eingekauften Getränke (Getränkerechnungen `tco.werg`, VK laut `tco.produkte`) − Reinigung (Pauschale je Montag) − Provision (Prozent vom Verkaufswert).
- **Einzahlungen** des Monats = Summe aller FI-Buchungen auf dem Konto „Einzahlungen“ (`ch_konto_einnahmen`, Vorgabe 8005) im **Buchungsmonat** (`einzahlungenJeMonat`).
- **Offene Posten** = Vortrag + Forderung − Einzahlungen. Gespeichert in `tco.forderungen`, neu gerechnet nach dem Speichern einer Rechnung und über den Knopf „Ab … berechnen“. Die Startkachel rechnet die Einzahlungen bei jedem Abruf nach (`saldoAktuell`).

### Weg einer Kartenzahlung heute

1. Zahlung am SumUp-Leser (Theke im Portal oder mobiles Terminal im Clubheim).
2. Job „SumUp-Zahlungen abholen“ speichert Transaktionen (`tco.su_transaktionen`) und Auszahlungen mit Gebühr je Transaktion (`tco.su_auszahlungen`).
3. SumUp überweist gesammelt, meist wöchentlich, abzüglich Gebühren.
4. Der Bankimport der FI-Belege teilt die Sammelgutschrift auf (`fi/sumup-auszahlung.ts`): Theke-Anteil brutto auf `THEKE_KARTE` (8005), Online-Zahlungen der Halle auf ihre Erlöse bzw. das Verrechnungskonto, Gebühren auf `SUMUP_GEBUEHR` (4970).
5. Erst diese FI-Buchung auf 8005 erscheint in der Forderungsliste – im Monat des Bankdatums.

### Schwächen

1. **Falscher Monat:** Kartenzahlungen vom Monatsende zählen erst im Folgemonat, weil der Buchungsmonat der Sammelgutschrift gilt.
2. **Kein Blick auf den Weg des Geldes:** Die Forderungsliste zeigt eine Summe „Einzahlungen“. Ob sie aus Karte oder Bargeld stammt, was bei SumUp noch unterwegs ist und welche Kartenzahlung keinen Thekenbeleg hat, steht in anderen Apps (Zahlungen, Verzehrbuch → Kassenberichte, FI-Belege).
3. **Drei Rechenwege für denselben Theke-Umsatz:** Forderungsliste (FI-Konto, Buchungsmonat), App Zahlungen (`summen()`, „davon Theke“, Zahlungstag), Bankimport (`aufteilen()`, je Auszahlung).
4. **„Berechnen“ von Hand:** Nach neuen FI-Buchungen muss die Forderungsliste neu berechnet werden.
5. **Kassenabgabe ohne Buchung:** „Erhalten“ im Kassenbericht ist nur ein Haken, die FI-Buchung Kasse an Bank fehlt ([theke-kasse.md](theke-kasse.md), „Offen“).
6. **Getränkepreise an zwei Stellen:** Reiter „Getränke und Preise“ der Clubhausabrechnung und App „Produkte und Preise“.
7. **Aufgaben verteilt:** Rechnung prüfen, Kartenzahlung klären, Abgabe bestätigen und Verzehr abrechnen liegen in vier Apps.

## 2. Vorschlag

### Eine App „Clubhaus“

Clubhausabrechnung und Verzehrbuch werden eine App. Sie zeigt zusätzlich den Theke-Teil aus Zahlungen und Zahlungsauswertung. Theke und Mein Verzehr bleiben unverändert. Die App „Zahlungen“ bleibt für alle Zahlungen (auch Halle und Online) bestehen.

| Reiter | Inhalt | kommt aus |
| --- | --- | --- |
| **Monat** | Aufgabenleiste, Abrechnung mit der Wirtin für den gewählten Monat, SumUp im Monat, Barkasse | Clubhausabrechnung → Forderungsliste |
| **Geldeingang** | jede Zahlung der Theke mit Weg (Karte, bar), Beleg im Portal, Stand bei SumUp, FI-Beleg; Klärfälle | Zahlungen (Theke-Teil), Verzehrbuch → Kassenberichte |
| **Einkauf** | Rechnungen der Lieferanten prüfen, Beleg und Positionen nebeneinander (Abschnitt 5) | Clubhausabrechnung → Rechnungen |
| **Verzehr der Mitglieder** | Positionen, Belege, Monatsabschluss | Verzehrbuch, unverändert |
| **Auswertung** | Getränkeabsatz, Einnahmen und offene Posten, Theke-Zahlungen über die Jahre | Clubhausabrechnung → Getränkeabsatz, Zahlungsauswertung (Theke-Teil) |

Getränke und Preise werden nur noch in „Produkte und Preise“ gepflegt; im Clubhaus steht ein Absprung. Die gemerkten Belegzuordnungen bleiben in den Einstellungen (*Clubhaus und Verzehr → Clubhaus*).

### Reiter „Monat“

- **Aufgabenleiste** wie in den FI-Belegen: Kartenzahlungen zu klären, Getränkerechnungen zu prüfen, Kassenabgaben zu bestätigen, Verzehr abzurechnen. Grüne Null = nichts zu tun. Ein Klick öffnet die Stelle.
- **Abrechnung mit der Wirtin** als Tabelle mit Herkunft je Zeile: Verkaufswert der eingekauften Getränke, Reinigung, Provision, Forderung; darunter der Geldeingang getrennt nach **Karte am SumUp-Leser** und **Bar eingezahlt**; offener Posten des Monats, Vortrag, offener Posten gesamt. Drucken und Ablage in Paperless wie bisher.
- Die Seite rechnet bei jedem Öffnen neu. Der Knopf „Ab … berechnen“ entfällt; `tco.forderungen` wird beim Ablegen festgeschrieben.
- **SumUp im Monat:** kassiert, ausgezahlt, unterwegs, Gebühren, Zahl der Sammelgutschriften mit Buchungsstand, Klärfälle.
- **Barkasse:** letzter Abschluss mit Differenz, offene Abgabe.

### Reiter „Geldeingang“

- Liste je Tag: Weg, Beleg im Portal (Thekenbeleg bzw. „n Zahlungen, Auszahlung vom …“), Betrag, Stand bei SumUp (unterwegs, ausgezahlt am), FI-Beleg. Kartenzahlungen einer Auszahlung stehen in einer aufklappbaren Zeile.
- Filter: Alle, Karte, Bar, Noch nicht gebucht, Zu klären.
- **Seitenbereich Auszahlung:** Aufteilung der Sammelgutschrift (Theke → 8005, Halle online → 8003, Gebühren → 4970, Gutschrift auf dem Bankkonto) – dieselben Zahlen wie im Bankimport.
- **Zu klären** mit Aktionen an Ort und Stelle:
  - *nur bei SumUp* (am Leser kassiert, kein Thekenbeleg): „Thekenbeleg nachtragen“, „Gehört zu Beleg …“, „Kein Thekenumsatz“.
  - *nur im Portal* (als Karte kassiert, keine Zahlung bei SumUp): „Zahlart auf Bar ändern“, „Beleg stornieren“.
- **Kassenabgabe:** „Erhalten und buchen“ bestätigt die Abgabe und legt den FI-Beleg Kasse an Bank an.

### Eine Rechenregel „Geldeingang Clubhaus“

Eine Funktion auf dem Server liefert je Zahlung: Weg, Zahlungstag, Brutto, Gebühr, Stand (kassiert → ausgezahlt → gebucht), Thekenbeleg, FI-Beleg. Daraus lesen Forderungsliste, Startkachel, Vereinsübersicht (Diagramm Clubhaus), App Zahlungen („davon Theke“), Bankimport (Aufteilung der Sammelgutschrift) und Arbeitsvorrat. Gebucht wird weiterhin nur über die FI-Belege; das Clubhaus zeigt den FI-Beleg an und bucht nicht daran vorbei (Ausnahme: die Kassenabgabe, über dieselbe Buchungsfunktion wie die manuelle Buchung).

## Entscheidungen

Torsten, 24.12.2026:

| Nr. | Frage | Entscheidung |
| --- | --- | --- |
| 1 | Wer trägt die SumUp-Gebühren? | **Der Verein** – wie heute schon umgesetzt: Der Wirtin wird der Bruttobetrag angerechnet, die Gebühr geht auf 4970. |
| 2 | Zählt angeschriebener Verzehr der Mitglieder als Geldeingang der Wirtin? | **Nein.** Für die Wirtin zählt eine Kartenzahlung **erst mit der SumUp-Buchung im FI-Beleg**. Was noch nicht gebucht ist, steht als „unterwegs“ daneben und mindert die Forderung nicht. |
| 3 | Kartenzahlung zum Zahlungstag statt zum Buchungstag? | **Seit 31.12.2026 wieder am Zahltag**, gebucht 1360 an 8005. Davor: ~~Ja, im Monat des Zahlungstags.~~ **Geändert am 24.12.2026 abends:** Karte zählt erst mit der Auszahlung von SumUp, im Monat der gebuchten Gutschrift; Bargeld zählt direkt. Es gilt [clubhaus-neue-ansicht.md](clubhaus-neue-ansicht.md); die Abschnitte unten zu Zahlungstag, Stichtag und Festschreibung sind überholt. |
| 4 | Forderung aus dem Einkauf oder aus dem tatsächlichen Verkauf? | **Die Berechnung bleibt, wie sie ist:** Verkaufswert der eingekauften Getränke − Reinigung − Provision. |

### Was sich daraus für die Rechnung ergibt

- Forderung, Reinigung, Provision: unverändert.
- Einzahlungen: weiterhin die FI-Buchungen auf dem Konto „Einzahlungen“. Neu ist nur die **Monatszuordnung des Theke-Anteils einer SumUp-Sammelgutschrift**: Er wird auf die Monate der Zahlungstage seiner Transaktionen verteilt (aus `tco.su_auszahlungen` → `tco.su_transaktionen.zeitpunkt`), nicht mehr dem Buchungsmonat zugerechnet. Eine Auszahlung über den Monatswechsel teilt sich auf zwei Monate.
- Dafür muss der FI-Beleg der Sammelgutschrift seine Auszahlung kennen. Heute findet der Bankimport sie nur beim Vorbelegen über Betrag und Datum. Bei der Umsetzung wird die Zuordnung FI-Beleg ↔ Auszahlungstag gespeichert.
- Rückfall: Hat eine Gutschrift keine gespeicherte Auszahlung (Ersatzregel `sumupErsatz`, Payouts-Recht fehlt), bleibt es beim Buchungsmonat, mit Hinweis in der Zeile.
- Bargeld und alle übrigen Buchungen auf dem Konto: Buchungsmonat wie bisher.
- Bereits in Paperless abgelegte Monate bleiben, wie sie abgelegt sind. Die neue Zuordnung gilt ab dem ersten Monat nach der Umstellung; der Stichtag wird bei der Umsetzung festgelegt.

## 3. Umsetzung (Vorschlag für die Reihenfolge)

Wie bei den FI-Belegen als **umschaltbare Ansicht**; die bisherige Clubhausabrechnung und das Verzehrbuch bleiben bestehen, bis die neue Ansicht abgenommen ist.

1. Rechenregel „Geldeingang Clubhaus“ auf dem Server, Verknüpfung FI-Beleg ↔ SumUp-Auszahlung, Monatszuordnung nach Zahlungstag; Forderungsliste, Startkachel und Vereinsübersicht lesen daraus. Tests mit Auszahlung über den Monatswechsel und mit Rückfall.
2. App „Clubhaus“ mit den Reitern Monat und Geldeingang, Aufgabenleiste, Einträge im Arbeitsvorrat.
3. Klärfälle im Geldeingang (Aktionen), Kassenabgabe mit FI-Buchung.
4. Reiter Einkauf, Verzehr der Mitglieder und Auswertung aus den bestehenden Bausteinen einhängen; Getränkepreise nur noch in „Produkte und Preise“.
5. Handbuch (`modules/tco/anwenderhandbuch/clubhaus.md`), Menü (ein Eintrag „Clubhaus“ statt Clubhausabrechnung und Verzehrbuch), Rechte unverändert (`tco.clubhaus:*`, `tco.verzehr:*`, `tco.onlinezahlung:display` für SumUp-Angaben).

## 4. Bei der Umsetzung zu prüfen

- **Erlöskonto des Verzehrs** (`tco.vz_cfg.erloeskonto`): Ist es dasselbe wie das Konto „Einzahlungen“ (8005), zählen Sammelabrechnungen der Mitglieder heute schon als Einzahlung der Wirtin. Nach Entscheidung 2 soll angeschriebener Verzehr nicht zählen; nach Entscheidung 4 bleibt die Berechnung, wie sie ist. Den heutigen Stand im Portal ansehen und mit Torsten klären, bevor etwas geändert wird.
- **Kassenabgabe in FI buchen:** Im Entwurf enthalten, aber nicht ausdrücklich entschieden. Konten (Kasse 1000 an Bank 1200) und Zeitpunkt (Bestätigung oder Bankeingang) klären.
- **Terminalzahlungen ohne Thekenbeleg:** Bis die Theke im Portal mit Zahlart Karte genutzt wird, gelten sie als „Kartenterminal Clubheim“ und sind nichts zu klären ([zahlungen.md](zahlungen.md), Regel 2a). Diese Regel bleibt.
- **Kassensicherungsverordnung:** unverändert offen ([theke-kasse.md](theke-kasse.md)).
- Die Zahlen im Entwurf sind Beispiele; echt ist nur der Verkaufswert Mai 2026 (2.743,40 €, aus der Vereinsübersicht).

## 5. Einkauf: Rechnungen der Lieferanten erfassen

Torsten, 24.12.2026: „Ja, als Konzept bitte, und die Erfassung von Rechnungen der Lieferanten.“ Entwurf: Bild 4 im Entwurf (oben verlinkt).

### Heute

1. Der Getränkebeleg kommt über den Dokumenteneingang nach Paperless. Der n8n-Workflow liest ihn mit KI und schreibt die Positionen als JSON in ein Paperless-Feld ([clubhausabrechnung.md](clubhausabrechnung.md)).
2. **Aus Belegen anlegen** (Knopf, oder Job `tco.clubhaus.belege`, der nicht eingeplant ist) legt daraus die Getränkerechnung an. Gutschriften, Lieferscheine, Belege ohne Auftragsnummer und schon vorhandene Rechnungsnummern werden ausgelassen; der Grund steht nur in der Meldung nach dem Klick.
3. Jede so angelegte Rechnung ist „zu prüfen“. Geprüft wird in einem Dialog (`RechnungDialog.tsx`): Zeilen laut Beleg, Zuordnung „abrechnen als“ mit **Merken**, **Zuordnung übernehmen**, darunter die Positionen über die ganze Getränkeliste, darunter die Paperless-Belege.
4. **Belege zuordnen** verknüpft Rechnungen ohne Beleg nachträglich.

Schwächen: Der Beleg ist im Dialog nicht neben den Positionen zu sehen. Belegzeilen und Positionen sind zwei Tabellen mit einem Zwischenschritt. Ob die Summe der Positionen zum Belegbetrag passt, prüft niemand. Ausgelassene Belege verschwinden nach der Meldung aus dem Blick. Ob die Rechnung bezahlt ist, steht nur in den FI-Belegen.

### Vorschlag (Reiter „Einkauf“)

| Punkt | Vorschlag |
| --- | --- |
| **Anlegen** | Der Job läuft jede Nacht (Vorschlag 06:20), der Knopf bleibt für „jetzt“. Niemand muss ans Anlegen denken. |
| **Liste links** | Rechnungen je Monat mit Lieferant, Datum, Brutto und Stand: *zu prüfen* (mit Grund, z. B. „1 Zeile bestätigen“), *geprüft*, *bezahlt am …* bzw. *noch nicht bezahlt*. Filter: Zu prüfen, Nicht angelegt, Ohne Beleg, Noch nicht bezahlt, Alle. |
| **Nicht angelegt** | Ausgelassene Getränkebelege bleiben als eigene Gruppe stehen, mit Grund und Aktion: Lieferschein → Hinweis, zu welcher Rechnung er gehört; ohne Auftragsnummer → Nummer nachtragen und anlegen. |
| **Eine Tabelle statt zwei** | Je Belegzeile: Text laut Beleg, Menge, *abgerechnet als*, Kisten, EK netto, Betrag, Art der Zuordnung. Nur Zeilen mit Vorschlag oder ohne Zuordnung brauchen eine Auswahl; **Merken** ist dort vorbelegt. Der Schritt „Zuordnung übernehmen“ entfällt. Die Sicht „alle Getränke mit Anzahl“ bleibt für die Erfassung von Hand. |
| **Beleg daneben** | Die PDF-Vorschau steht dauerhaft rechts neben den Positionen, mit „In Paperless öffnen“. Auf schmalen Bildschirmen darunter. |
| **Summenprüfung** | Brutto aus den Positionen gegen den Betrag des Belegs (Toleranz wie bei der Belegsuche, 5 Cent). Bei Abweichung bleibt die Rechnung „zu prüfen“ und nennt die Differenz. |
| **Zahlstand** | Aus den FI-Belegen über dasselbe Paperless-Dokument (`tco.fipapermap`): *bezahlt am* mit FI-Beleg, sonst *noch nicht bezahlt*. Nur Anzeige, gebucht wird in den FI-Belegen. |
| **Wirkung auf die Forderung** | Am Kopf der Rechnung steht, in welchem Monat sie zählt und mit welchem Verkaufswert. |
| **Ablauf mit der Tastatur** | **Geprüft, nächste** (Enter) sichert und öffnet die nächste zu prüfende Rechnung – wie „Fehlende Belege“ in den FI-Belegen. |
| **Lieferant** | Nur Anzeige am Rechnungskopf und in der Liste: der Korrespondent des verknüpften Paperless-Dokuments. Kein eigenes Feld im Portal, nichts nachzuziehen. |
| **Vom Handy** | **Beleg scannen** nutzt den vorhandenen Scan-Baustein und legt das Foto in den Dokumenteneingang; die Rechnung entsteht mit dem nächsten Lauf. |

Unverändert bleiben: die Reihenfolge der Zuordnung (Auswahl, gemerkte Zuordnung, Zeilenart, Stichwort, KI-Vorschlag nur als Vorschlag), die Umrechnung abweichender Gebinde, die Regeln für Pfand, Pfandrückgabe und Logistik, die Berechnung von Brutto und Verkaufswert sowie die Speicherung (`tco.werg`, `tco.werg_info`, `tco.werg_beleg`).

### Entscheidungen zum Einkauf

Torsten, 24.12.2026:

| Frage | Entscheidung |
| --- | --- |
| Gutschriften der Lieferanten | Kommen nur als **Pfandrückgabe** vor und werden direkt auf der Rechnung abgezogen. Das deckt die Position PFANDRÜCKGABE (negativ, ohne MwSt.) wie bisher ab. Eine eigene Erfassung von Gutschriften gibt es nicht. |
| Rechnungen ohne Getränke (Speisen, Verbrauchsmaterial) | **Gehören nicht in den Einkauf** und erscheinen dort nicht. Im Reiter stehen nur Getränkebelege (gefülltes Paperless-Feld der Clubhausabrechnung bzw. Buchung auf dem Konto Getränke-Wareneingang). |
| Lieferant | Ist in Paperless immer gepflegt (Korrespondent). Das Portal zeigt ihn nur an; kein neues Feld, keine Nacherfassung für alte Rechnungen. |

## 6. Fachkonzept zu Schritt 1 und 2 (Rechenregel, Monat, Geldeingang)

### Daten

| Neu oder geändert | Zweck |
| --- | --- |
| `tco.su_auszahlungen.internenr` (neu) | FI-Beleg, mit dem die Sammelgutschrift gebucht wurde. Der Bankimport trägt ihn beim Buchen ein, wenn die Vorbelegung aus einer gespeicherten Auszahlung stammt (`sumupVorbelegung`); ein Storno des FI-Belegs leert ihn. |
| `tco.forderungen.festgeschrieben_am` (neu) | Monat ist abgelegt und wird nicht mehr neu gerechnet. Gesetzt bei „In Paperless ablegen“. |
| Vereinsdaten: `ch_zahlungstag_ab` (neu, bei den übrigen Clubhaus-Einstellungen) | erster Monat, ab dem Kartenzahlungen nach Zahlungstag zugeordnet werden. Davor gilt der Buchungsmonat. |
| `tco.vz_kassenbericht.internenr` (neu, nur falls die Abgabe gebucht werden soll) | FI-Beleg der Kassenabgabe. |

Keine neue Tabelle für den Geldeingang: Er wird aus FI-Buchungen, SumUp-Transaktionen, Auszahlungen, Thekenbelegen und Kassenberichten gelesen.

### Rechenregel `geldeingangClubhaus(von, bis)`

Liefert Zeilen mit: Weg (`KARTE`, `BAR`, `SONSTIG`), Tag, Betrag brutto, Gebühr, Stand, Thekenbeleg, SumUp-Code, Auszahlungstag, FI-Beleg, zählt-für-Monat.

1. **Karte:** jede erfolgreiche Terminalzahlung aus `tco.su_transaktionen`, die nicht zu einer Online-Zahlung gehört (wie `abgleichen()` heute). Stand *kassiert* → *ausgezahlt* (Eintrag in `tco.su_auszahlungen`) → *gebucht* (dort `internenr` gesetzt). Für die Wirtin zählt sie nur im Stand *gebucht*, im Monat ihres Zahlungstags (deutsche Zeit).
2. **Bar und Sonstiges:** FI-Buchungen auf dem Konto „Einzahlungen“, die nicht aus einer verknüpften SumUp-Gutschrift stammen – Buchungsmonat wie bisher.
3. **SumUp-Gutschrift ohne Verknüpfung** (Ersatzregel, alte Belege): bleibt als eine Zeile im Buchungsmonat, mit Hinweis „ohne Auszahlungsdaten“.
4. **Kontrolle:** Die Summe der gebuchten Kartenzahlungen einer Auszahlung muss dem Theke-Anteil ihres FI-Belegs auf dem Konto „Einzahlungen“ entsprechen. Weicht sie ab (z. B. Position im Bankimport von Hand geändert), zählt der FI-Betrag, verteilt im Verhältnis der Zahlungstage, und die Zeile bekommt einen Hinweis.

`einzahlungenJeMonat` in `clubhaus/logik.ts` ruft diese Regel auf; `monatRechnen`, `forderungBerechnen` und `saldoAktuell` bleiben sonst unverändert. Die App Zahlungen (`summen()`, „davon Theke“) und der Bankimport (`aufteilen()`) nutzen dieselbe Abgrenzung „Terminalzahlung der Theke“.

### Schnittstellen (alle lesend außer den genannten)

| Route | Zweck | Recht |
| --- | --- | --- |
| `GET /clubhaus/monat?jahr&monat` | Abrechnung mit der Wirtin mit Herkunft je Zeile, SumUp im Monat, Barkasse, Aufgabenzahlen | `tco.clubhaus:display` |
| `GET /clubhaus/geldeingang?von&bis&filter` | Zeilen der Rechenregel, Auszahlungen als Gruppe | `tco.clubhaus:display`; SumUp-Angaben nur mit `tco.onlinezahlung:display` |
| `GET /clubhaus/geldeingang/auszahlung/:tag` | Aufteilung einer Sammelgutschrift wie im Bankimport | wie oben |
| `GET /clubhaus/aufgaben` | Zahlen der Aufgabenleiste | `tco.clubhaus:display` |
| `POST /clubhaus/geldeingang/klaeren` | Klärfall erledigen: Thekenbeleg nachtragen, Beleg zuordnen, „Kein Thekenumsatz“ mit Grund | `tco.verzehr:admin` |
| `POST /verzehr/kassenberichte/:id/bestaetigen` (erweitert) | Abgabe bestätigen und, falls gewünscht, in FI buchen | wie heute |

### Oberfläche

- `modules/tco/web/clubhaus/neu/` mit `ClubhausNeu.tsx` (Reiter über die Adresse `?reiter=`), `Monat.tsx`, `Geldeingang.tsx`, später `Einkauf.tsx`; Regeln ohne Oberfläche in `neu/regeln.ts`. Umschalter wie in den FI-Belegen (persönliche Einstellung `clubhaus.ansicht`, Vorgabe `bisher`).
- Bausteine wiederverwenden: Aufgabenleiste und Seitenbereich der FI-Belege (dafür aus `fi/neu/` in gemeinsame Bausteine heben), `BelegVorschau`, `PdfDialog`, `ResponsiveTable`, Scan-Knopf, Kassenberichte.
- Handy: Reiter untereinander, Abrechnung als Karten, Seitenbereich als Dialog.
- Arbeitsvorrat *Clubhaus*: zusätzlich „Kartenzahlung klären“ und „Kassenabgabe bestätigen“.

### Tests

- Rechenregel ohne Datenbank: Auszahlung über den Monatswechsel, Zahlung unterwegs, Rückfall ohne Auszahlungsdaten, von Hand geänderter Theke-Anteil, Stichtag `ch_zahlungstag_ab`.
- Mit Datenbank: Bankimport setzt und Storno leert die Verknüpfung; Forderungsliste vor und nach dem Stichtag; festgeschriebener Monat bleibt.
- Browser: Monat und Geldeingang am Rechner und am Handy, Klärfall erledigen.
