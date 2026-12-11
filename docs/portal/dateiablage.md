# Dateiablage: wo hochgeladene Dateien liegen (Konzept, Variante C)

Stand 10.12.2026 · Entscheidung Torsten: **Variante C (Mischung)**, Start mit Stufe 1: alle Anlagen der Vorstands-App
(Dokumente und kleine Bilder an Aufgaben, Themen, Sitzungen und Tagesordnungspunkten) gehen nach Paperless, das Portal
speichert nur die Verknüpfung. Noch nicht umgesetzt – Umsetzung später, siehe Issue „Dateiablage Stufe 1“.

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

Vorgabe: Das Portal speichert an Aufgabe, Thema, Sitzung bzw. Tagesordnungspunkt nur die Verknüpfung zum Paperless-Dokument.

- Neuer Ablagekontext `vs.anlage` in der zentralen Paperless-Zuordnung (Administration → Schnittstellen → Paperless).
  Vorschlag: Titel = Dateiname, Korrespondent = wer hochlädt, Dokumenttyp „Vorstand Anlage“, Speicherpfad „Vorstand“,
  Notiz = Thema/Aufgabe bzw. Sitzung/TOP, Feld DOKID. Alles in der Zuordnung änderbar.
- `vs_anlagen` und `vs_themen_anlagen` bekommen `paperless_id` (plus `ablage_fehler`, `ablage_versuch`). Prüfregel neu:
  entweder Link (`url`) oder Datei (`inhalt` oder `paperless_id`).
- Hochladen: Die Datei wird angenommen und sofort nach Paperless gegeben (`kontextAblegen`, mit Nachlauf, falls Paperless
  länger braucht). Sobald die Dokumentnummer da ist, wird `inhalt` geleert. Bis dahin – und wenn Paperless nicht erreichbar
  ist – bleibt die Datei vorübergehend im Portal; ein Job versucht die Ablage erneut (Abstand wachsend), der Fehler ist an der
  Anlage sichtbar. Ohne konfiguriertes Paperless bleibt alles wie heute.
- Dateitypen, die Paperless ablehnt (z. B. ZIP, Markdown aus dem Protokoll-Import), bleiben mit Hinweis im Portal.
  Alternative: beim Hochladen ablehnen – Entscheidung bei der Umsetzung.
- Öffnen: das Portal holt das **Original** aus Paperless (`download(id, true)`) und reicht es mit der bisherigen
  Rechteprüfung durch. Vorstand, Helfer und „Meine Aufgaben“ brauchen keinen Paperless-Zugang.
- Löschen im Portal löst nur die Verknüpfung; das Dokument bleibt in Paperless (Archiv).
- Kopieren statt Datei duplizieren: Beim Einplanen eines Themas in eine Sitzung (`themaZuordnen`) und beim Parken eines
  Tagesordnungspunkts (`topParken`) wird heute der Dateiinhalt kopiert – künftig nur die `paperless_id`.
- Präsentation: Folien mit Bildern aus Sitzungsanlagen (`praesentation/folien.ts`) holen das Bild aus Paperless.
- Größengrenzen je Sitzung/Thema bleiben (zählen weiter `groesse`), damit niemand Paperless mit Riesendateien füllt.
- Bestehende Anlagen: einmaliger Umzug über denselben Job; erst nach bestätigter Dokumentnummer wird `inhalt` geleert.
- Links (URL-Anlagen) bleiben unverändert.
- Tests: Ablage mit Paperless-Attrappe, Fehlerfall, Umzug, Kopieren beim Einplanen/Parken, Öffnen über Paperless.

## Stufe 2: Dateiordner für Medien (ca. 1,5–2 Tage)

- Kleiner Dateispeicher im Kern (`server/src/lib/dateispeicher.ts`): ablegen, lesen (mit Range für Videos), löschen über einen
  Schlüssel; in der Datenbank stehen nur Name, Typ, Größe, Prüfsumme und Schlüssel.
- Ordner über `DATEI_PFAD` (Standard `./data/dateien`), absolute Pfade wie `/mnt/nas/portal/dateien` möglich (siehe README, Windows: `docs/windows-docker.md`).
- Umzug: Hilfe-Videos, Anleitungen, Vereinsdokumente, „Was ist neu“-PDFs, Präsentationsvorlagen.
- Nebeneffekt: Videos lassen sich vorspulen, ohne dass das Portal die ganze Datei in den Speicher lädt.

## Sicherung (gehört zu beiden Stufen)

Das Backup des Stacks (`backup/backup.sh`) sichert die Portal- und die Paperless-**Datenbank** und seit 11.12.2026 auch die
**Paperless-Dokumente** (`media/documents`) als Tagesstände mit Hardlinks unter `paperless_dokumente/<datum>` (Issue 639, erster
Schritt). Sichtbar unter Administration → Sicherung, Überwachung im Arbeitsvorrat; Rücksicherung siehe README. Offen: der
Dateiordner aus Stufe 2 muss ebenso in die Sicherung.

## Offen

- Hochladen über den persönlichen Helfer-Link (ohne Anmeldung) gibt es nicht; nur „Meine Aufgaben“ kann Dateien anhängen.
- Speicherpfad und Dokumenttyp für Vorstands-Anlagen in Paperless festlegen (Standard oben, änderbar in der Zuordnung).
