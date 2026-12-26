# Rechnungen verwalten: abgerechnet wird erst nach dem Spieltermin (Prüfung 07.12.2026)

Eine Buchung lässt sich einer Rechnung erst zuordnen, wenn ihr **Spieltermin vorbei** ist (Ende der Buchung erreicht; bei Abos der erste offene Termin der Serie).

**Fehler behoben:** Die *automatische Zuordnung* rechnete auch Buchungen von **heute** ab, die noch nicht gespielt waren (Prüfung nur auf das Datum) – eine danach stornierte Stunde stand dann schon auf der Rechnung. Jetzt gilt überall dieselbe Prüfung (`zuordnen` in `halle/daten.ts`, ohne Sonderweg „bis heute“); der Vorschlag im Dialog *Automatisch zuordnen* wählt nur gespielte Buchungen vor, heutige, noch nicht gespielte tragen den Hinweis „Heute – noch nicht gespielt“ und werden beim Buchen übersprungen. Keine neue Funktion (`tco.halle:edit`, Funktionsschalter *Automatisch zuordnen*). Test `server/test/tco_platz.test.ts` (Rest-Abo vor und nach dem Spieltermin), `server/test/tco_halle.test.ts`.
