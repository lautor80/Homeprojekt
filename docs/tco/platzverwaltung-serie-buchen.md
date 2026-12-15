# Platzverwaltung → Serie buchen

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

Unverändert gegenüber der früheren App: 1 · Was wird gebraucht (Mitglied oder Verein ohne Rechnung, Anzahl Plätze, Platzart, Kandidaten) → 2 · Wann (einmalig, wöchentlich, 2-wöchentlich, monatlich; erster/letzter Termin, Uhrzeit, Notiz) → **Verfügbarkeit prüfen** → 3 · Vorschläge (Platzkombinationen) → 4 · Übersicht Termine × Plätze → 5 · Zusammenfassung. Gebucht wird über den Knopf im Dialogfuß (**Verbindlich buchen** bzw. **n Abo-Serie(n) anlegen**). Belegte Termine nur mit „belegte Termine auslassen“.

## Technik

- Oberfläche: `modules/tco/web/platz/Serienbuchung.tsx` → `SerienbuchungDialog` (Props `vorgabe: SerienVorgabe`, `onClose`, `onFertig`); `Serienbuchung` ist nur noch die Weiterleitung. Eingebunden in `Platzverwaltung.tsx` (Kopf, `Belegung` → `EintragDialog.onSerie`, `Abos` → `verlaengern`).
- Server unverändert: `GET /platz/serie/stamm`, `POST /platz/serie/pruefen`, `POST /platz/serie` (`platz/routes.ts`, Logik `platz/serie.ts`), Recht `tco.platz:serie`.
- Menü: Kachel und Menüpunkt *Serienbuchung* entfallen; die Route `/tco/serienbuchung` bleibt (Recht `tco.platz:admin`) als Weiterleitung.

## Rechte

- **Serie buchen** (Knopf, *Als Serie buchen…*, *Abo anlegen*, *Verlängern*): `tco.platz:serie` (Zielname `tco.serienbuchung:edit`). Ohne das Recht fehlen die Knöpfe, die Platzverwaltung bleibt sonst gleich.
- **App Platzverwaltung**: `tco.platz:admin`.
- Migration `203_platz_serienbuchung_zusammen.sql`: Rollen mit `tco.platz:serie` bekommen `tco.platz:admin` (und, wenn sie die Platzverwaltung bisher nicht hatten, `tco.platz:abotermine`); Rollen mit `tco.platz:admin` bekommen `tco.platz:serie`. Sportwart und Hallenwart sehen damit dieselbe App.

## Nicht enthalten

Eine laufende Serie ändern (andere Uhrzeit oder anderer Platz für alle kommenden Termine). Dafür: Abo ab einem Datum **beenden** und neu anlegen, oder einzelne Termine in der Belegung verlegen.
