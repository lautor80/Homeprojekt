# Dokumentensuche (Volltextsuche in Paperless)

Stand 17.12.2026 · Wunsch Torsten: Livesuche in Paperless als eigene App (nicht in der Suche der Startseite) und eingebettet im
Linkdialog der Anlagen. Anwenderhandbuch: `modules/tco/anwenderhandbuch/dokumentensuche.md`.

## Aufbau

| Teil | Datei |
| --- | --- |
| Suche, Rechte, Fundstelle, Zwischenspeicher | `modules/tco/server/dokumentsuche/logik.ts` |
| Routen (`/dokumentsuche`, `/dokumentsuche/dokument/:id`, `/dokumentsuche/bereiche`) | `modules/tco/server/dokumentsuche/routes.ts` |
| Volltext-Aufruf an Paperless | `Paperless.volltext()` in `server/src/lib/paperless.ts` |
| Suchbereiche | Tabelle `tco.ds_bereich` (Migration 221, Bereich Buchhaltung: 222) |
| App | `modules/tco/web/dokumentsuche/Dokumentensuche.tsx`, Suchfeld `PaperlessSuche.tsx` |
| Linkdialog der Anlagen | `WebModule.anlagenLinkSuche` → `LinkSuche.tsx`, Knopf im `AnlagenRahmen` |
| Sitzung und TOP | `LinkDialog` in `vorstand/SitzungDialoge.tsx`: Suche unter Adresse/Bezeichnung (mit Suchrecht) |
| Schadensmeldung | `DokumenteDialog` in `instandhaltung/Instandhaltung.tsx`: `PaperlessSuche` mit `quelle`, `auswahl`, `leerZeigen`; Route `/instandhaltung/paperless/suche` nutzt `volltextSuchen` mit dem Bereich der Instandhaltung (Typen/Pfade der Stammdaten + FI), Vorschau `/instandhaltung/paperless/:id/vorschau` |
| Test | `server/test/tco_dokumentsuche.test.ts` |

## Rechte

Das Portal spricht mit Paperless über **ein** Dienstkonto, Paperless weiß nicht, wer sucht. Deshalb prüft das Portal:

- Recht `tco.dokumentsuche:display`: suchen (App und Linkdialog). Migration gibt es allen Rollen mit `tco.vorstand:display`.
- **Suchbereich** = Dokumenttyp und/oder Speicherpfad (Namen wie in Paperless) + Portalrecht. Sichtbar ist ein Dokument, wenn
  ein Bereich passt (Typ und Pfad, soweit angegeben) und der Benutzer dessen Recht hat. Vorbelegt: Speicherpfad *Mitglieder* →
  `tco.mitglieder:display`, Speicherpfad *Vorstandsprotokolle* → `tco.vorstand:display`, Speicherpfad *Buchhaltung*
  (Rechnungen und Belege, Migration 222) → `tco.fi:display`.
- `tco.dokumentsuche:alle`: ohne Bereiche, ganz Paperless. `tco.dokumentsuche:admin`: Bereiche pflegen.
- Öffnen (`/dokumentsuche/dokument/:id`) braucht nur die Anmeldung und den passenden Bereich, damit Links aus Anlagen auch
  ohne die App funktionieren. Dokumente außerhalb der eigenen Bereiche: 404 mit Hinweis.

## Suche und Last

- Paperless-Volltext (`/api/documents/?query=`, Whoosh-Index) mit Fundstelle (`__search_hit__.highlights`). Das HTML von
  Paperless wird auf dem Server in Textstücke zerlegt (`auszugAus`), die Oberfläche bekommt kein HTML.
- Oberfläche: ab 3 Zeichen (reine Zahl = Paperless-Nummer schon ab 1 Ziffer), 400 ms Pause nach dem Tippen, veraltete
  Antworten zählen nicht.
- Je Suche höchstens wenige Anfragen: Bereiche nur mit Typ gesammelt (`document_type__id__in`), nur mit Pfad gesammelt
  (`storage_path__id__in`), mit beidem je Bereich eine. Wer alles sieht: eine Anfrage. Höchstens 30 Treffer.
- Zeitlimit 4 s je Anfrage, danach Hinweis statt Fehler; kein Eintrag als Störung der Schnittstelle.
- Zwischenspeicher: Treffer je (Bereiche, Begriff) 60 s; Paperless-Zugang mit Typen, Pfaden, Korrespondenten 5 min.
  Ändern der Bereiche leert beides.

## Grenzen

- Paperless findet ganze Wörter und Wortanfänge, keine beliebigen Wortteile; neue Dokumente erst nach der Texterkennung.
- Nicht in der Suche der Startseite (Entscheidung 17.12.2026).
- Nicht in Mitglieder-Dokumenten, Transport, Miete, FI-Belegen: dort wird abgelegt, nicht auf andere Dokumente verwiesen.
- Ein Link aus einer Anlage zeigt das Dokument nur Personen mit Recht auf dessen Bereich.
