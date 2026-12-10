# Dateiablage: wo hochgeladene Dateien liegen (Konzept, Variante C)

Stand 10.12.2026 · Entscheidung Torsten: **Variante C (Mischung)**. Noch nicht umgesetzt – dieses Dokument beschreibt Bestand, Ziel und Stufen.

## Ziel

Hochgeladene Dateien sollen nicht mehr in der Portal-Datenbank liegen, wo sie die Datenbank und jede Sicherung aufblähen.
Archivwürdige Dokumente gehören nach **Paperless** (dort liegen Belege, Mitgliederakte und Protokolle schon), große Medien in
einen **Dateiordner** (lokal oder NAS). Kleine Dateien, die das Portal selbst öffentlich ausliefern oder nach Frist löscht, bleiben.

## Bestand (Dezember 2026)

| Wo im Portal | Tabelle | heute | Ziel |
|---|---|---|---|
| Aufgaben-Anhänge (Meine Aufgaben, Themenparkplatz) | `tco.vs_themen_anlagen` (`schritt_id`) | Datenbank | **Paperless** |
| Anlagen eines Themas | `tco.vs_themen_anlagen` | Datenbank | **Paperless** |
| Anlagen einer Sitzung / eines TOP | `tco.vs_anlagen` | Datenbank | **Paperless** |
| Hilfe-Videos, Anleitungen, Vereinsdokumente | `core.hilfe_videos` (Video bis 200 MB) | Datenbank | **Dateiordner** |
| „Was ist neu“-PDFs | `core.neuigkeiten.pdf` | Datenbank | **Dateiordner** |
| Präsentationsvorlagen | `tco.praesentation_vorlagen` (bis 40 MB) | Datenbank | **Dateiordner** |
| Rundschreiben-Anhänge und -Bilder | `tco.rundschreiben_anhaenge` | Datenbank, Bilder öffentlich unter `/rundschreiben/bild/…` | bleibt |
| Aushang-Bilder | `tco.aushang_bilder` | Datenbank | bleibt |
| Fotos „Schaden melden“ | `tco.ih_anhang` | Datenbank, Löschung nach Frist (Standard 24 Monate) | bleibt |
| Foto des Zählerstands | `tco.zaehlerstand.foto` | Datenbank | bleibt |
| Zuwendungsbestätigung | `tco.zuw_kopf.pdf` | Datenbank **und** Paperless | bleibt (unveränderliches Original mit Prüfsumme) |
| nuLiga-Abruf | `tco.nuliga_listenabrufe.datei` | Datenbank | bleibt (Systemdatei) |

Schon in Paperless: FI-Belege, Mitgliederakte und Dokumenten-Upload, Dokumenteneingang, freigegebene Vorstandsprotokolle,
erzeugte PDFs (Rechnungen, Mahnungen, Abschluss, Haushalt, Rundschreiben-Archiv, Schlüsselbelege …), siehe
`modules/tco/server/paperless-kontexte.ts`.

### Warum einiges bleibt

- **Rundschreiben- und Aushang-Bilder** müssen ohne Anmeldung über eine Portal-Adresse erreichbar sein; schon verschickte
  Mails verweisen darauf. Ein Umzug bringt kaum Platz und riskiert kaputte Bilder.
- **Schadensfotos** sind Arbeitsmaterial und werden nach Frist automatisch gelöscht. Rechnungen und Angebote zu einer Meldung
  werden schon heute als Paperless-Dokument verknüpft.
- **Zuwendungsbestätigungen** brauchen das unveränderte Original samt Prüfsumme im Portal; die Kopie in Paperless gibt es bereits.

## Stufe 1: Vorstands-Anlagen nach Paperless (ca. 1,5 Tage)

- Neuer Ablagekontext `vs.anlage` in der zentralen Paperless-Zuordnung (Administration → Schnittstellen → Paperless).
  Vorschlag: Titel = Dateiname, Korrespondent = wer hochlädt, Speicherpfad „Vorstand“, Notiz = Thema/Aufgabe bzw. Sitzung/TOP.
- `vs_anlagen` und `vs_themen_anlagen` bekommen `paperless_id`; `inhalt` bleibt nur, solange die Ablage aussteht.
- Hochladen: Datei landet sofort im Portal (wie heute), ein Job legt sie in Paperless ab und leert danach `inhalt`.
  Ist Paperless nicht erreichbar, bleibt die Datei im Portal und der Job versucht es erneut (wie beim Protokoll: Fehler sichtbar).
- Öffnen: das Portal holt die Datei aus Paperless und reicht sie mit der bisherigen Rechteprüfung durch. Helfer und
  Vorstand brauchen keinen Paperless-Zugang.
- Löschen im Portal löst nur die Verknüpfung; das Dokument bleibt in Paperless (Archiv).
- Bestehende Anlagen: einmaliger Umzug über denselben Job.
- Links (URL-Anlagen) bleiben unverändert.

## Stufe 2: Dateiordner für Medien (ca. 1,5–2 Tage)

- Kleiner Dateispeicher im Kern (`server/src/lib/dateispeicher.ts`): ablegen, lesen (mit Range für Videos), löschen über einen
  Schlüssel; in der Datenbank stehen nur Name, Typ, Größe, Prüfsumme und Schlüssel.
- Ordner über `DATEI_PFAD` (Standard `./data/dateien`), absolute Pfade wie `/mnt/nas/portal/dateien` möglich (siehe README, Windows: `docs/windows-docker.md`).
- Umzug: Hilfe-Videos, Anleitungen, Vereinsdokumente, „Was ist neu“-PDFs, Präsentationsvorlagen.
- Nebeneffekt: Videos lassen sich vorspulen, ohne dass das Portal die ganze Datei in den Speicher lädt.

## Sicherung (gehört zu beiden Stufen)

Das Backup des Stacks (`backup/backup.sh`) sichert heute die Portal- und die Paperless-**Datenbank**, aber nicht die
Paperless-Dokumente (`PAPERLESS_PFAD/media`) und künftig nicht den Dateiordner. Beides muss in die nächtliche Sicherung
und in die Sicherungsüberwachung, sonst sind Dateien nach dem Umzug schlechter gesichert als heute.

## Offen

- Hochladen über den persönlichen Helfer-Link (ohne Anmeldung) gibt es nicht; nur „Meine Aufgaben“ kann Dateien anhängen.
- Speicherpfad und Dokumenttyp für Vorstands-Anlagen in Paperless festlegen (Standard oben, änderbar in der Zuordnung).
