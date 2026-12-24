# Clubhaus: Alternativvorschlag (Konzept, 24.12.2026)

Stand: **Konzept, nichts umgesetzt.** Torsten, 24.12.2026: „Mach auch mal noch einen Alternativvorschlag für die Clubhausabrechnung. Betrachte auch die Zahlungen über SumUp. Fasse im Vorschlag Logiken und Apps zusammen, wo es Sinn macht.“ Die Entscheidungen vom selben Tag stehen im Abschnitt [Entscheidungen](#entscheidungen).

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
| **Einkauf** | Getränkerechnungen, Belege anlegen und zuordnen | Clubhausabrechnung, unverändert |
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
| 3 | Kartenzahlung zum Zahlungstag statt zum Buchungstag? | **Ja.** Eine gebuchte Kartenzahlung zählt im Monat ihres Zahlungstags. |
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
