# Saisonale Gestaltung

**Stand:** 08.12.2026

Das Portal bekommt je nach Datum einen dezenten Auftritt: eine Leiste unter der Kopfzeile und ein Band mit Gruß und Motiv
auf der Startseite. Tabellen, Formulare, Dialoge und die Farben der Apps bleiben im Fiori-Standard, die Akzentfarbe bleibt.

Je Zeitraum gibt es **drei Motive**, die alle paar Tage wechseln (Vorgabe: alle 3 Tage, einstellbar 1–30).

| Zeitraum (Vorgabe) | Kopfzeile | Motive auf der Startseite (3 im Wechsel) |
|---|---|---|
| **Advent** 1.12.–26.12. | Lichterkette | Tannen mit Kugeln (Tennisball, Orange) · Adventskranz · geschmückter Baum mit Geschenken |
| **Nikolaus** 5.12.–6.12. | Lichterkette | Stiefel voller Tennisbälle · Nikolaus mit Mitra und Stab · Sack mit Geschenken und Schläger |
| **Weihnachten (Christkind)** 24.12.–26.12. | Lichterkette | Stern über dem Stall · Christkind (Engel) · Bescherung mit Kerzen |
| **Silvester und Neujahr** 31.12.–1.1. | goldene Linie, Funken | Feuerwerk · Anstoßen mit Jahreszahl · Uhr kurz vor zwölf mit Rakete |
| **Winter** ab 1.12. | eisblaue Linie | verschneite Tannen · Schneemann mit Schläger · verschneites Netz |
| **Frühling** ab 1.4. | grüne Linie | Blumen · Platzaufbereitung (Walze, Linien) · Blütenzweig mit Schmetterling |
| **Sommer** ab 1.6. | orange Linie | Sonne und Ball · Schläger auf dem Sandplatz · Sonnenschirm |
| **Herbst** ab 1.10. | goldene Linie | fallendes Laub · bunter Baum · Kürbisse und Regenwolke |

Überschneiden sich Anlässe (Advent und Nikolaus bzw. Christkind), gilt der **kürzere**.

## Zeitsteuerung

Administration → Einstellungen → Portal → **Erscheinungsbild**, Block „Saisonale Gestaltung“:

- **an/aus** für das ganze Portal.
- **Zeitraum:** „Automatisch nach Datum“ oder fest eine Jahreszeit bzw. ein Anlass (zum Ausprobieren, für Sonderfälle).
- **Jahreszeiten:** Starttag (T.M.) und Gruß je Jahreszeit. Jede gilt bis zum Start der nächsten; vor dem ersten Start im
  Jahr gilt die letzte des Vorjahres (Winter bis 31.3.).
- **Anlässe:** eigener Zeitraum von–bis (auch über den Jahreswechsel, z. B. 20.12.–6.1.), an/aus und Gruß. Ein Anlass
  überlagert die Jahreszeit. Weitere Anlässe (Ostern, Saisoneröffnung) kommen als Eintrag in
  `SAISON_VORGABE.anlaesse` mit drei Motiven in `web/src/shell/saisonMotive.tsx` dazu.
- **Bildwechsel:** alle … Tage das nächste der drei Motive (fortlaufend nach Datum, auf allen Geräten gleich).
- **Bewegung:** fallender Schnee, Blüten und Laub. Ohne Bewegung – und immer bei „Bewegung reduzieren“ im System – liegen
  die Teilchen still.

Maßgeblich ist der Kalendertag in Europe/Berlin (`web/src/datum.ts`).

## Technik

- `web/src/saison.ts`: Vorgaben, Prüfung der gespeicherten Werte, `auftritt(einstellung, datum)` – rein, getestet in
  `server/test/saison.test.ts`.
- Gespeichert als eine Einstellung `portal.saison` (core.settings), öffentlich lesbar wie Name, Logo und Akzentfarbe.
- `web/src/shell/saisonMotive.tsx`: die Motive als SVG (ohne Bilddateien), Bausteine wie Tanne, Tennisball, Geschenk, Kerze.
- `web/src/shell/Saison.tsx` + `saison.css`: `SaisonKopf` (Shell, oben im Inhaltsbereich, ohne Höhe, fängt keine Klicks ab)
  und `SaisonBand` (Startseite).
- Browser-Test: `e2e/tests/saison.spec.ts`.
