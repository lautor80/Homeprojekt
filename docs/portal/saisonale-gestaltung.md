# Saisonale Gestaltung

**Stand:** 12.12.2026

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

### Tennisjahr

Zwölf Anlässe begleiten die Vereinssaison lückenlos vom 7.1. bis 30.11. (vorgegeben eingeschaltet, je Anlass abschaltbar,
Zeiträume und Grüße änderbar). Im Dezember gelten weiter Advent, Nikolaus, Christkind und Silvester; vom 2.1. bis 6.1. der Winter.
Je Anlass gibt es ein Motiv; die Linie im Kopf hat die Farbe des Anlasses.

| Anlass (Vorgabe) | Motiv auf der Startseite | Teilchen |
|---|---|---|
| **Hallensaison** 7.1.–28.2. | Halle mit Lampen, blauer Teppichplatz | Schnee |
| **Grand-Slam-Auftakt Melbourne** 17.1.–1.2. (überlagert die Hallensaison) | blauer Hartplatz, Sonne, fliegender Ball | hüpfende Bälle |
| **Platzaufbereitung** 1.3.–10.4. | Sandplatz mit halb gelegten Linien, Walze, Ziegelmehl-Sack | Ziegelmehl |
| **Saisoneröffnung** 11.4.–30.4. | Platz mit Netz, Wimpelkette, „Saison JJJJ“ | Konfetti |
| **Medenrunde** 1.5.–24.5. | Anzeigetafel HEIM 5 : 4 GAST, gekreuzte Schläger | hüpfende Bälle |
| **Sandplatz-Hochsaison** 25.5.–21.6. | Rutschspur mit Staubwolke | Ziegelmehl |
| **Rasenwochen** 22.6.–14.7. | gestreifter Rasen, Erdbeerschale, violette Linie | Blüten |
| **Sommerferien / Jugendcamp** 15.7.–15.8. | Ballkorb, Hütchen, Kinderschläger, Sonne | hüpfende Bälle |
| **Clubmeisterschaften** 16.8.–6.9. | Siegertreppchen mit Pokal und Jahreszahl | Konfetti |
| **Spätsommer** 7.9.–30.9. | tiefe Abendsonne hinter dem Platz | Funken |
| **Saisonabschluss** 1.10.–25.10. | Laub auf dem Platz, Bank mit zwei Bier, Schläger | Laub |
| **Plätze winterfest** 26.10.–30.11. | Platz unter Plane, Pfostenkappen, beleuchtete Halle | Laub |

## Zeitsteuerung

Administration → Einstellungen → Portal → **Erscheinungsbild**, Block „Saisonale Gestaltung“:

- **an/aus** für das ganze Portal.
- **Zeitraum:** „Automatisch nach Datum“ oder fest eine Jahreszeit bzw. ein Anlass (zum Ausprobieren, für Sonderfälle).
- **Jahreszeiten:** Starttag (T.M.) und Gruß je Jahreszeit. Jede gilt bis zum Start der nächsten; vor dem ersten Start im
  Jahr gilt die letzte des Vorjahres (Winter bis 31.3.).
- **Anlässe:** eigener Zeitraum von–bis (auch über den Jahreswechsel, z. B. 20.12.–6.1.), an/aus und Gruß. Ein Anlass
  überlagert die Jahreszeit. Weitere Anlässe (z. B. Ostern) kommen als Eintrag in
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
