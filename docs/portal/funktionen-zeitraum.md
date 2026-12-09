# Zeitraum je App (Funktionsschalter)

**Stand:** 09.12.2026

Manche Apps werden nur zu bestimmten Zeiten im Jahr gebraucht – z. B. die Mannschaftsmeldung vom 1.11. bis 12.12.
Statt den Funktionsschalter zweimal im Jahr umzulegen, lässt sich jede App auf einen **Zeitraum im Jahr** beschränken.
Außerhalb wirkt das wie der Schalter „Aus“: für alle Benutzer (auch Administratoren) nicht im Menü, nicht auf der Startseite,
Rechte gelten als nicht vorhanden, Routen antworten mit 403. Daten und Rollen bleiben.

## Bedienung

*Administration → Einstellungen → Funktionen*: Bei jeder App (außer den festen Apps der Administration) öffnet das
Kalendersymbol den Dialog **Zeitraum**:

- Haken „Nur in einem Zeitraum des Jahres“ mit *Von* und *Bis* (Eingabe „1.11.“, beide Tage einschließlich).
  Liegt *Bis* vor *Von*, reicht der Zeitraum über den Jahreswechsel (z. B. 15.12.–15.1.).
- ohne Haken: ganzjährig.
- *Auf Standard zurücksetzen*: wieder der Vorschlag der Anwendung (sichtbar im Dialog, mit Begründung).

In der Liste stehen „nur 1.11.–12.12.“ und – wenn heute außerhalb – „außerhalb des Zeitraums – wieder ab …“.
Ruft jemand die Adresse einer geschlossenen App auf, sieht er „… ist zurzeit geschlossen“ mit dem nächsten Beginn.
Jede Änderung erzeugt einen Änderungsbeleg (*Funktionsschalter*, Aktion `FUNKTION_ZEITRAUM`).

## Technik

- Maßgeblich ist der Kalendertag in Europe/Berlin (`server/src/datum.ts`); der Zustand wird spätestens alle 30 Sekunden neu berechnet.
- Standard je App meldet das Modul an: `ServerModule.zeitraeume` (`AppZeitraum`: `app`, `von`, `bis` als „MM-TT“, `grund`),
  z. B. `TCO_ZEITRAEUME` in `modules/tco/server/funktionen.ts`.
- Gespeichert wird nur die Abweichung vom Standard: `core.funktionen.zeitraum_gesetzt`, `zeitraum_von`, `zeitraum_bis`
  (Migration `025_funktionen_zeitraum.sql`; beide leer = ganzjährig).
- Logik: `server/src/funktionsschalter.ts` (`imZeitraum`, `naechsterBeginn`), `server/src/lib/funktionen.ts`
  (`zeitraeumeWirksam`, `ausserhalbAm`, `berechnen`), Route `PUT /api/funktionen/zeitraum`.
- Sitzung: `/api/auth/me` liefert unter `aus.zeitraum` die Apps, die nur wegen des Zeitraums aus sind.
- Oberfläche: `web/src/pages/FunktionenPage.tsx` (Dialog), `web/src/shell/Shell.tsx` (Hinweisseite), Tag-Eingabe
  `TagFeld` (`web/src/components/FormFields.tsx`) und Tag-Hilfen in `web/src/datum.ts` – dieselben wie bei der saisonalen Gestaltung.
- Tests: `server/test/funktionen.test.ts`.
