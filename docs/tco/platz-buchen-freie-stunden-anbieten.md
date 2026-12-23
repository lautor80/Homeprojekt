# Platz buchen → Freie Stunden anbieten lassen, Preis für schwache Zeiten

Entscheidungen Torsten 23.12.2026: für alle Hallennutzer (Mitglied oder Gast), nur mit ausdrücklichem Einschalten durch die Person; günstiger Preis fest an
schwach gebuchten Zeiten, **kein** Last-Minute-Rabatt (sonst warten Leute, die ohnehin buchen, auf den Rabatt).

## Freie Stunden anbieten lassen

*Platz buchen → Kalender → Freie Stunden anbieten lassen*: Wochentage und Tageszeiten wählen (Vormittag 8–12, Mittag 12–15, Nachmittag 15–18, Abend 18–22 Uhr),
höchstens 1 bis 3 Nachrichten je Woche, **Ja, Angebote schicken**. Vorher geht nichts hinaus; *Ausschalten* löscht die Zustimmung samt Wunschzeiten.

Job `tco.platz.angebot` (täglich 17:30): Ist morgen zu einer Wunschzeit mindestens eine Stunde in der Halle buchbar (gleiche Regeln wie *Freie Zeit suchen*), geht eine
Nachricht mit den freien Zeiten und dem Preis je Stunde hinaus; Antippen öffnet den Kalender des Tages. Reserviert wird nichts. Keine Nachricht bekommt, wer morgen schon
spielt, für die Halle gesperrt ist, das Recht `tco.platzbuchung:edit` nicht (mehr) hat oder seine Wochengrenze erreicht hat (gleitend sieben Tage). Nur Hallenplätze,
nur September bis April.

Weg: Anlass *Freie Hallenstunden für morgen anbieten* der [Benachrichtigungen](platz-buchen-benachrichtigungen.md), Vorgabe **Push**; *aus* blendet den Knopf aus.
Ohne Push-Gerät weist der Dialog darauf hin. Push-Art `tco:PLATZ_ANGEBOT`. Was nicht zugestellt wurde, zählt nicht auf die Wochengrenze.

Technik: `modules/tco/server/platz/angebot.ts`, Tabellen `tco.platz_angebot` (Wunschzeiten, Zeitpunkt der Zustimmung) und `tco.platz_angebot_versand`
(Migration `253_platz_angebot.sql`), `GET/PUT/DELETE /platz/angebot`, Oberfläche `AngebotDialog` in `web/platz/Frei.tsx`. Test `server/test/tco_platz_angebot.test.ts`.

## Preis für schwache Zeiten (Schlüssel 013)

Die Preisgruppe *Einzelbuchung Winter* hat eine fünfte Preisklasse (`KEY_NEBENZEIT` in `halle/preis.ts`). Ohne gepflegten Preis ändert sich nichts. Einrichten:

1. *Hallenauswertung → Wann wird gebucht?* zeigt die schwachen Zeiten.
2. *Hallenpreise → Wochenplan → Einzelbuchung Winter*: **Neuer Zeitraum ab** wählen und *Anlegen* – sonst gälte der Preis rückwirkend, auch für noch nicht abgerechnete Stunden.
3. **+ Preis** legt den Schlüssel 013 an: Bezeichnung (z. B. „HALLENMIETE NEBENZEIT“) und Preis eintragen, die Zeiten im Plan eintragen (der neue Block schneidet den alten Preis aus), *Prüfen*, *Speichern*.

Kalender, Preisliste, Buchung, Rechnung und Angebots-Nachricht zeigen den Preis dann von selbst. Er gilt unabhängig davon, wie früh gebucht wird. Abo-Preise sind nicht betroffen.
