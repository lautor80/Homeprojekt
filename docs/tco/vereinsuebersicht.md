# Vereinsübersicht

Kennzahlen des Vereins auf einen Blick: **Mitglieder, Finanzen, Clubhaus, Jugend, Halle, Instandhaltung und Portal-Benutzer**,
je Bereich Kacheln und Diagramme. Menü *TC Oberthal → Vereinsübersicht* (`/tco/uebersicht`). Code: `modules/tco/web/dashboard/`,
Server `modules/tco/server/dashboard/`.

## Aufbau (seit Dezember 2026)

- **Kopf:** Geschäftsjahr und *Neu laden*. Darunter die **Sprungleiste** mit allen Bereichen, die man sehen darf – ein Klick
  springt hin (und klappt einen zugeklappten Bereich auf).
- **Hinweis auf den Arbeitsvorrat:** Der Arbeitsvorrat steht auf der **Startseite** ([Arbeitsvorrat](arbeitsvorrat.md)). Gibt es
  offene Aufgaben, zeigt die Vereinsübersicht nur ein Band „n offene Aufgaben im Arbeitsvorrat“, das zur Startseite führt.
- **Bereiche** als Abschnitte, jeweils **auf- und zuklappbar** (Pfeil rechts in der Titelzeile) und mit *Zur Präsentation*.
- **Kacheln** für alle Kennzahlen in einer einheitlichen Darstellung (der frühere Umschalter *Kacheln / Cards* und die
  Mitglieder-Zeilen sind entfallen). Unten rechts zeigt ein Symbol, was ein Klick tut:
  - **Lupe** – Detail-Popup (z. B. Beitragsstufenwechsel, Offene Hallenstunden, Rohertrag); im Popup führt
    **„<App> öffnen“** weiter in die App.
  - **Pfeil** – springt direkt in die App, in der man weiterarbeitet (nur mit deren Recht):

| Kennzahlen | App |
|---|---|
| Mitglieder gesamt, Eintritte, Austritte, Beitragsstufenwechsel, Aktive Jugendliche | Mitglieder |
| Forderungen, Einzahlungen, Rohertrag (Clubhaus) | Clubhausabrechnung |
| Buchungen ohne Beleg | FI-Belege |
| Gewinn, Saldo Konten | Einnahmen und Ausgaben |
| Trainingsstunden | Abrechnung Jugendtraining |
| Belegungsquote | Platzverwaltung |
| Offene Hallenstunden | Rechnungen verwalten |
| Offenes Gutschein-Guthaben (Wertgutscheine in Euro, Zehnerkarten-Stunden in der Fußzeile; siehe [Gutscheine](gutscheine.md)) | Gutscheine |
| Offene Schäden, Sicherheitsrisiken, Gesperrte Plätze, Erledigte Schäden | Schadensmeldungen |

- **Beitragsstufenwechsel** ist kritisch (orange), solange Jugendliche umzustellen sind.
- **Gemerkt im Browser:** dauerhaft die gewählten Geldkonten, die Ansicht *Gesamtstunden / je Trainer*, der Zeitraum der
  Belegungsquote und welche Bereiche zugeklappt sind; **für die Sitzung** das Geschäftsjahr und die Jahresauswahl der Diagramme
  (am nächsten Tag ist wieder das laufende Jahr vorbelegt).

## Rechte je Bereich

`tco.dashboard:display` öffnet die App. Was man darin sieht, regelt **je Bereich ein eigenes Leserecht** (Rollenpflege,
*Allgemein → Vereinsübersicht*):

| Recht | Bereich |
|---|---|
| `tco.dashboard:mitglieder` | Mitglieder (Kacheln, Mitgliederentwicklung, Detail Beitragsstufenwechsel) |
| `tco.dashboard:finanzen` | Finanzen (Gewinn, Buchungen ohne Beleg, Saldo Konten mit Liquidität und Diagramm) |
| `tco.dashboard:clubhaus` | Clubhaus |
| `tco.dashboard:jugend` | Jugend |
| `tco.dashboard:halle` | Halle (auch Einzelbuchungen, Detail Offene Hallenstunden) |
| `tco.dashboard:instandhaltung` | Instandhaltung |
| `tco.dashboard:benutzer` | Portal-Benutzer |

**Übergang:** Migration `166_dashboard_bereiche.sql` gibt allen Rollen, die die Vereinsübersicht schon sehen, **alle**
Bereiche – es ändert sich nichts, bis man eine Rolle einschränkt. So lässt sich z. B. dem Jugendwart nur *Jugend* oder dem
Hallenwart nur *Halle* freigeben, ohne dass er Kontostände sieht. Der **Beitragsstufenwechsel** braucht zusätzlich
`tco.dashboard:edit`. Ohne freigegebenen Bereich zeigt die Seite einen Hinweis. Die Präsentationen
(*Zur Präsentation*, Katalog) haben eigene Rechte (`tco.praesentation:*`).

## Laden

- `GET /dashboard?jahr=&halZeitraum=` liefert nur noch die **Kennzahlen** der erlaubten Bereiche – parallel gerechnet.
- Die **Diagramme lädt jeder Bereich selbst**: `GET /dashboard/diagramm/MITGLIEDER?jahr=&mtgJahr=`, `…/FINANZEN?jahr=&finJahre=&finKonten=`,
  `…/CLUBHAUS?jahr=`, `…/JUGEND?jahr=&jugJahre=&jugAnsicht=`, `…/HALLE?jahr=&halJahre=`; dazu wie bisher `…/halle-einzel` und
  `…/benutzer`. Eine Auswahl in einem Diagramm (Jahre, Konten, Ansicht) lädt nur dieses Diagramm neu; die bisherige Grafik bleibt
  stehen, bis die neue da ist.
- Jeder Endpunkt prüft das Recht seines Bereichs (403 sonst), ebenso `GET /dashboard/detail/:key`.

## Darstellung auf allen Geräten

- **Diagramme** werden in der gemessenen Breite gezeichnet (gemeinsame Bausteine, siehe [Diagramme](../portal/diagramme.md)):
  auf dem Handy bleibt die Schrift lesbar, Legende und Titel brechen um, die Achse beschriftet nur jede n-te Stelle.
- **Detail-Popups** nutzen die gemeinsame Tabelle (`ResponsiveTable`): Sortieren und Filtern im Spaltenkopf, Statusfarbe je Zeile,
  auf Handy und Tablet als Karten – beim Beitragsstufenwechsel mit der Auswahl der neuen Beitragsstufe in jeder Karte.

## Bereiche und Diagramme

**Mitglieder:** Kacheln Mitglieder gesamt, Eintritte, Austritte, Beitragsstufenwechsel (Detail mit Stichtag, neuer Beitragsstufe je
Zeile und *Ausgewählte wechseln*, Änderungsbeleg). Diagramme Mitgliederentwicklung je Monat – das Jahr ist über die Auswahlliste
wählbar, vom ersten Eintritt bis zum laufenden Jahr; das Folgejahr erscheint, sobald dafür Eintritte erfasst sind, ohne Auswahl gilt
das Geschäftsjahr – und über zehn Jahre (Folgejahr dann als zusätzliche Säule).

**Finanzen:** Gewinn, Buchungen ohne Beleg und die analytische Card **Saldo Konten** mit Einnahmen/Ausgaben/Kontostand je Monat,
Auswahl Geschäftsjahre und Geldkonten, Liquidität zum aktuellen Monat.

**Geldkonten** sind 1000–1299 und seit 31.12.2026 **1360 Geldtransit** (Torsten): online bezahltes, noch nicht ausgezahltes Geld. Es gibt nur
eine Regel, `kontoart()` in `modules/tco/server/finanz/logik.ts`; sie gilt für Vereinsübersicht, *Einnahmen und Ausgaben*, Folien (`FIN_*`),
Cockpits und den Geldbestand im Haushaltsplan. Jahresabschluss und Kassenprüfung gehen nach der Kennzahl BA/BK und enthielten 1360 schon.
Folgen: Einnahmen mit Gegenkonto 1360 zählen im Monat der Zahlung; Auszahlungen (1200 an 1360) ändern die Summe nicht. Darlehensraten laufen
ebenfalls über 1360, 2024 bis zur Umbuchung am 31.12. gesammelt. Die Kontenauswahl speichert „alle“ als leere Liste (`geldkonten` in
`tco.uebersicht.ansicht`), damit neue Konten von selbst dabei sind; die ältere Auswahl `finKonten` wird nicht mehr gelesen.

**Saldo Konten:** **Nicht bezahlte Rechnungen** (#28, gemeinsame Rechnung `modules/tco/server/offeneposten.ts`): offene Rechnungen zum Stichtag aus Halle (gedruckt/versendet/teilbezahlt, Rest nach Teilzahlungen; bezahlte bis zum Zahltag), Verzehr (gestellte Abrechnungen und offene Gastbelege, ohne die per Lastschrift im Beitragslauf eingezogenen) und Beitragsläufen (bis zur Verbuchung in FI); „In Bearbeitung“ und „Forderung ausgefallen“ zählen nicht. Eine Rechnung im Hallen-Lastschriftlauf zählt nur einmal (bei der Halle). **Nach Fälligkeit** (seit 31.12.2026): In Liquidität und Monatsverlauf zählt eine Rechnung erst, wenn sie fällig ist, nicht schon ab dem Erstellen. Fällig ist sie bei der Halle nach Versand bzw. Druck + Zahlungsziel (wie im Mahnwesen; per Lastschrift am Einzugstag), beim Verzehr zur eigenen Fälligkeit (Gastbelege sofort), bei Beitragsläufen am Einzugstag des Laufs. Liquidität = Geldkonten + Forderungen Clubhaus + fällige Rechnungen + Kredite; darunter **Noch nicht fällig** mit Datum und **Ausblick Liquidität** (`liquiditaet_ausblick`), wenn es solche Rechnungen gibt. Im Monatsverlauf gestrichelte Linie „inkl. fälliger Rechnungen“ (bis Monatsende fällig und noch nicht bezahlt) und dahinter der **Ausblick** (`ausblick`, `faelligeJeMonat`): immer die nächsten zwei Monate, bei späteren Fälligkeiten länger, als heutiger Kontostand + bis dahin fällige Rechnungen − eigene offene Rechnungen (`abgang`, seit 01.01.2027: Merkposten und Überweisungen aus dem Zahlungslauf, `abgaenge()` in `zahlungslauf/rechnung-stand.ts`; die Zahl *Ausblick Liquidität* bleibt ohne sie); keine Prognose weiterer Einnahmen oder Ausgaben. Er erscheint nur, wenn das laufende Jahr gewählt ist. Dieselbe Darstellung in *Einnahmen und Ausgaben*. Nicht bezahlte Rechnungen erscheinen außerdem im Jahresabschluss als Hinweis (in der EAR nach dem Zuflussprinzip richtig nicht enthalten).

**Clubhaus:** Forderungen (aktueller Stand inkl. Vortrag, negativ = Guthaben der Wirtin wie in der Liquidität; dazu gestellt im Jahr und Vortrag), Einzahlungen (mit aktuell offenem Betrag), Rohertrag (Detail), Diagramm *Clubhaus je Monat*
mit Verkaufswert der Einkäufe (Monat des Einkaufs), Rohertrag und Einzahlungen (Monat der FI-Buchung). Grundlage ist `forderungslisteAktuell` in
`modules/tco/server/clubhaus/logik.ts`: die gespeicherte Forderungsliste, aber mit den Einzahlungen nach heutigem Stand in FI. Die Liste selbst schreibt nur
das Sichern einer Rechnung oder „Berechnen“ fort; später gebuchte Einzahlungen fehlten deshalb vorher in Kacheln, Diagramm und Liquidität. Künftige Monate, in denen
nur die vorausgerechnete Reinigung steht, zählen nicht. Der Vortrag bleibt laut Liste; fehlen im Vorjahr Einzahlungen, melden das die Kachel und die App Clubhaus
(`einzahlungenFehlend`). „Berechnen“ zieht den Vortrag der Folgejahre um die Änderung des Endstands mit, ihre Monatswerte bleiben.

**Jugend:** Trainingsstunden im laufenden Monat, aktive Jugendliche, Diagramm Trainingsstunden *Gesamtstunden* oder *je Trainer*
mit Jahresauswahl.

**Halle:** Hallenbelegung je Monat (Jahresauswahl) mit den Segmenten Abo, Einzelbuchung, Einzelbuchung zukünftig und **Jugendtraining**, dazu die Hallenbelegung der letzten fünf Jahre in Gesamtstunden (`charts.ts → halleStundenLesen`). Jugendtraining = Buchungen auf den Kunden „JUGENDTRAINING“ (wie die Vorgabe der Ausschlussliste; `JUGEND_KUNDE`) plus feste Belegungen der Art TRAINING auf Hallenplätzen (`festeTrainingStunden`: je Termin und Hallenplatz, leere Platzliste = alle Hallenplätze, ohne abgesagte Termine und Freiplätze). Das Diagramm „Einzelbuchungen“ zählt Jugendtraining-Buchungen nicht mit.
Die Hallenstunden der letzten fünf Jahre erscheinen als gestapelte Balken **Abo**, **Jugendtraining** (eigene Farbe), **Einzelbuchung**
und künftige Einzelbuchungen. Für die Jahre bis 2024 sind die Buchungsdaten nur unvollständig übernommen; dort gelten feste Referenzwerte
(`HALLE_REFERENZ` in `dashboard/charts.ts`): 2022 Abo 970 / Jugend 554 / Einzel 283, 2023 1.569 / 654 / 696, 2024 991 / 847 / 409 Std.

**Belegungsquote Halle:** Zeitraum in der Kachel wählbar – laufender Monat, Saison (01.09.–30.04.) oder Kalenderjahr, jeweils bis heute (`GET /dashboard?halZeitraum=MONAT|SAISON|JAHR`). Kapazität = Buchungszeiten der aktiven Hallenplätze („gültig ab“ zählt nicht, nur „gültig bis“); Buchungen ohne Platz (aus SAP übernommen) zählen innerhalb der Buchungszeiten der Halle mit, Buchungen auf Freiplätzen nicht **Offene Hallenstunden** (Kachel mit Detail, `GET /dashboard/detail/HAL_ABR`): gebucht, aber noch nicht bezahlt – vergangene und künftige Buchungen ohne Rechnung (Preis je Termin aus den Hallenpreisen; Abos mit allen offenen Terminen in den Stunden und dem Abo-Preis im Betrag) sowie nicht bezahlte Rechnungen (Status in Bearbeitung, gedruckt, versendet, teilbezahlt) mit den Stunden ihrer Buchungspositionen und dem offenen Betrag abzüglich Teilzahlungen; ohne Stornos, Ausschlussliste der Stammdaten, Jugendtraining, Hallensäuberung und Sperrungen **Einzelbuchungen der Halle** (Bereich Halle, drittes Diagramm, `GET /dashboard/halle-einzel?raster=TAG|WOCHE|MONAT|JAHR&jahr=`, `dashboard/halle-einzel.ts`): Balkendiagramm der Anzahl Einzelbuchungen – **Jahr** in der Auswahlliste (Vorbelegung Geschäftsjahr), Umschalter **Tag / Woche / Monat / Jahr** für die Summierung (Tag: alle Tage des Jahres mit Monatsmarken; Woche: Kalenderwochen Montag–Sonntag; Jahr: alle Jahre nebeneinander, das gewählte betont).

Einzelbuchung wie im Monatsdiagramm (Status 1/5 und Abos zur Einzelabrechnung, ohne Storno/entfallen); künftige Termine heller, darüber Summe, Stunden und Höchstwert, Stunden im Tooltip **Portal-Benutzer** (#30, Abschnitt am Ende, `GET /dashboard/benutzer?zeitraum=TAG|WOCHE|MONAT|JAHR|GESAMT`): Liniendiagramm der registrierten Benutzer über die Zeit (kumuliert nach Anlagedatum `core.users.created_at`) – letzte 30 Tage, 26 Wochen (KW), 24 Monate, je Jahr oder die gesamte Laufzeit (Raster automatisch: Tage/Wochen/Monate/Jahre); Linien „Benutzer gesamt“ und „davon Mitglieder“, darüber Anzahl, davon Mitglieder/Hallennutzer, neu im Zeitraum. Gelöschte Benutzer zählen nicht; importierte Benutzer zählen ab dem Importdatum

**Instandhaltung** (#205): offene Schäden, davon Sicherheitsrisiken und gesperrte Plätze, im laufenden Jahr erledigte Schäden mit Kosten.

Siehe auch [Kennzahlen berichtigt](vereinsuebersicht-kennzahlen-berichtigt.md).
