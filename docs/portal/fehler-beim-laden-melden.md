# Fehler beim Laden melden statt verschlucken (Prüfung 08.12.2026)

**Ausgangslage:** An vielen Stellen der Oberfläche stand `.catch(() => undefined)`. Schlug ein Abruf fehl, etwa wegen des Netzes, fehlender Rechte oder eines Serverfehlers, blieben Auswahllisten und Vorbelegungen ohne Meldung leer. Betroffen waren zum Beispiel:
- die Beitragsarten der Mitgliedsanträge
- die Gruppen in der Mitgliederliste
- die Produkte der Sammelrechnung
- die Ansichtsvarianten
- der eigene Hallenschlüssel in „Meine Mitgliedschaft“

**Jetzt:** `fehlerMelden('Beitragsarten')` aus `web/src/fehler.ts` (`@core/fehler`) zeigt unten im Bild „Beitragsarten konnten nicht geladen werden: …“. Damit sind 29 Stellen in 19 Dateien umgestellt. Die Hauptdaten einer Seite zeigen ihren Fehler weiter in der Seite selbst (`useLoad` bzw. MessageStrip).

**Bewusst still** bleiben Vorgänge, deren Fehlschlag niemanden betrifft:
- Kopieren in die Zwischenablage und Teilen
- Abmelden
- Nutzungsstatistik
- Sperren freigeben
- Hintergrundprüfungen wie der lokale Auftragsordner oder Zähler am Menü

**Sperrklinke:** Der Test `server/test/fehler_melden.test.ts` lässt die Zahl stiller Stellen nur sinken.
