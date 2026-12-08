# Saisonale Gestaltung

**Stand:** 08.12.2026

Das Portal bekommt je nach Datum einen dezenten Auftritt: eine Leiste unter der Kopfzeile und ein Band mit Gruß und Motiv
auf der Startseite. Tabellen, Formulare, Dialoge und die Farben der Apps bleiben im Fiori-Standard, die Akzentfarbe bleibt.

| Zeitraum (Vorgabe) | Kopfzeile | Startseite |
|---|---|---|
| **Weihnachten** 1.12.–26.12. (Anlass, überlagert den Winter) | Lichterkette | Schnee, Tannen, Kugeln als Tennisball und in Orange, „Frohe Weihnachten“ |
| **Winter** ab 1.12. | eisblaue Linie | Schnee, verschneite Tannen |
| **Frühling** ab 1.4. | grüne Linie | Blüten |
| **Sommer** ab 1.6. | orange Linie | Sonne, Sandplatz, Tennisball |
| **Herbst** ab 1.10. | goldene Linie | fallendes Laub |

## Zeitsteuerung

Administration → Einstellungen → Portal → **Erscheinungsbild**, Block „Saisonale Gestaltung“:

- **an/aus** für das ganze Portal.
- **Zeitraum:** „Automatisch nach Datum“ oder fest eine Jahreszeit bzw. ein Anlass (zum Ausprobieren, für Sonderfälle).
- **Jahreszeiten:** Starttag (T.M.) und Gruß je Jahreszeit. Jede gilt bis zum Start der nächsten; vor dem ersten Start im
  Jahr gilt die letzte des Vorjahres (Winter bis 31.3.).
- **Anlässe:** eigener Zeitraum von–bis (auch über den Jahreswechsel, z. B. 20.12.–6.1.), an/aus und Gruß. Ein Anlass
  überlagert die Jahreszeit. Weitere Anlässe (Ostern, Silvester, Saisoneröffnung) kommen als Eintrag in
  `SAISON_VORGABE.anlaesse` mit eigenem Motiv dazu.
- **Bewegung:** fallender Schnee, Blüten und Laub. Ohne Bewegung – und immer bei „Bewegung reduzieren“ im System – liegen
  die Teilchen still.

Maßgeblich ist der Kalendertag in Europe/Berlin (`web/src/datum.ts`).

## Technik

- `web/src/saison.ts`: Vorgaben, Prüfung der gespeicherten Werte, `auftritt(einstellung, datum)` – rein, getestet in
  `server/test/saison.test.ts`.
- Gespeichert als eine Einstellung `portal.saison` (core.settings), öffentlich lesbar wie Name, Logo und Akzentfarbe.
- `web/src/shell/Saison.tsx` + `saison.css`: `SaisonKopf` (Shell, oben im Inhaltsbereich, ohne Höhe, fängt keine Klicks ab)
  und `SaisonBand` (Startseite).
- Browser-Test: `e2e/tests/saison.spec.ts`.
