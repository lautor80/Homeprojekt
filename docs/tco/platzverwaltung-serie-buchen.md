# Platzverwaltung → Serie buchen

> **Stand 26.12.2026:** „Serie buchen“ ist kein eigener Dialog mehr, sondern der Teil **Mannschaft** bzw. **Mitglied** von [Feste Zeit anlegen](platzverwaltung-feste-zeit-anlegen.md). Dort stehen Einstiege, Aufbau und was sich geändert hat: Die Wahl „Verein (ohne Rechnung)“ entfällt (dafür Sperrzeit / Veranstaltung), neu sind mehrere Wochentage auf einmal. Dieser Text beschreibt die Buchungslogik dahinter; sie gilt weiter.

Seit 15.12.2026 (PR #764) ist die **Serienbuchung keine eigene App mehr**, sondern der Dialog **Serie buchen** der Platzverwaltung. Grund: Hallenwart und Sportwart arbeiten mit denselben Informationen (Belegung, Abos, Serien) und sind teils dieselben Personen. Eingesetzt wird die Serienbuchung vor allem für den **Spielbetrieb im Sommer auf den Freiplätzen (Platz 1–5)**, z. B. Medenspiele und Mannschaftstraining.

## Einstiege

| Wo | Vorbelegung |
| --- | --- |
| Kopf der Platzverwaltung → **Serie buchen** | keine (Platzart Freiplätze, erster Termin morgen) |
| Reiter **Belegung** → freie Zeit anklicken → **Als Serie buchen…** | Platz, Tag, Von/Bis, Mitglied bzw. vereinsinterner Name, Notiz aus dem Eintragen-Dialog |
| Reiter **Abos** → **Abo anlegen** | keine |
| Reiter **Abos** → **Verlängern** (je Abo) | Platz (über den Namen), Von/Bis, Buchende (Name passt zu einem Mitglied → Mitglied, sonst vereinsintern), Notiz; erster Termin = letzter Termin + 7 Tage, wöchentlich |
| alte Adresse `/tco/serienbuchung` (Favoriten, Lesezeichen) | leitet auf `/tco/platzverwaltung?tab=belegung&serie=1`, der Dialog öffnet sich |

Ein Vorbelegungsdatum in der Vergangenheit oder heute wird auf morgen gesetzt. Nach dem Buchen laden Belegung und Abos neu (Zähler `neu` in `Platzverwaltung`).

## Ablauf im Dialog

Seit 26.12.2026: 1 · Was ist es (Kachel Mannschaft oder Mitglied, dazu Mannschaft / Gruppe bzw. Mitglied und Notiz) → 2 · Wann und wo (einmalig, wöchentlich, 2-wöchentlich, monatlich; Datum, Wochentage, Uhrzeit, Anzahl Plätze, Platzart, Kandidaten, In den Ferien frei) → **Verfügbarkeit prüfen** → 3 · Prüfung (Vorschläge für Platzkombinationen, Übersicht Termine × Plätze) → 4 · Buchen (Zusammenfassung). Gebucht wird über den Knopf im Dialogfuß (**Verbindlich buchen** bzw. **n Abo-Serie(n) anlegen**). Belegte Termine nur mit „belegte Termine auslassen“. Seit 25.12.2026 lässt **Ferien und Feiertage → Termine auslassen** trainingsfreie Tage weg ([Trainingsplaner](platzverwaltung-trainingsplaner.md)).

## Mannschaft / Gruppe (15.12.2026)

Die Kachel **Mannschaft** (bis 25.12.2026 die Wahl *Mannschaft / Gruppe* unter **Gebucht für**): Eine Serie gehört dann einer Mitgliedergruppe (`tco.kal_gruppen`, z. B. „Herren 40“) – die Buchung für Mannschaften.

- Auswahl: aktive Mitgliedergruppen (`serienGruppen` in `platz/serie.ts`, im Stamm als `gruppen`). Gruppen mit nuLiga-Mannschaft (`tco.sb_mannschaften.gruppe_id`) stehen vorn und zeigen die Mannschaft („Herren 40 I“) und den Pfad im Baum.
- Buchung: `POST /platz/serie` mit `gruppe_id` (genau eines von `adrnr`, `intern`, `gruppe_id`). Kunde = Gruppenname in Großschrift, Preis 0, `assigned = 'X'` (ohne Rechnung), kein `benutzer_id`; jeder Termin trägt `tco.bookings.gruppe_id` (Migration `207_platz_buchung_mannschaft.sql`, `on delete set null` – der Name bleibt). Inaktive Gruppe → Fehler.
- Reiter **Abos**: Spalte *Gebucht für* (vorher *Mitglied*) mit Gruppen-Symbol; `abosLesen` liefert `gruppe_id`, **Verlängern** wählt die Gruppe wieder aus.
- Test: `tco_platz.test.ts` → *Serienbuchung (Hallenwart)*.

## Technik

- Oberfläche: `modules/tco/web/platz/Serienbuchung.tsx` → `SerienbuchungDialog` (Props `vorgabe: SerienVorgabe`, `fuer`, `kopf`, `onClose`, `onFertig`); `Serienbuchung` ist nur noch die Weiterleitung. Eingebunden über `FesteZeitDialog.tsx` in `Platzverwaltung.tsx` (Kopf, `Belegung` → `EintragDialog.onSerie`, `Abos` → `verlaengern`).
- Server unverändert: `GET /platz/serie/stamm`, `POST /platz/serie/pruefen`, `POST /platz/serie` (`platz/routes.ts`, Logik `platz/serie.ts`), Recht `tco.platz:serie`.
- Menü: Kachel und Menüpunkt *Serienbuchung* entfallen; die Route `/tco/serienbuchung` bleibt (Recht `tco.platz:admin`) als Weiterleitung.

## Rechte

- **Serie buchen** (Kacheln Mannschaft und Mitglied, *Wiederkehrend anlegen…*, *Abo anlegen*, *Verlängern*): `tco.platz:serie` (Zielname `tco.serienbuchung:edit`). Ohne das Recht fehlen die Knöpfe, die Platzverwaltung bleibt sonst gleich.
- **App Platzverwaltung**: `tco.platz:admin`.
- Migration `203_platz_serienbuchung_zusammen.sql`: Rollen mit `tco.platz:serie` bekommen `tco.platz:admin` (und, wenn sie die Platzverwaltung bisher nicht hatten, `tco.platz:abotermine`); Rollen mit `tco.platz:admin` bekommen `tco.platz:serie`. Sportwart und Hallenwart sehen damit dieselbe App.

## Nicht enthalten

Eine laufende Serie ändern (andere Uhrzeit oder anderer Platz für alle kommenden Termine). Dafür: Abo ab einem Datum **beenden** und neu anlegen, oder einzelne Termine in der Belegung verlegen.
