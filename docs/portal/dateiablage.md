# Dateiablage: wo hochgeladene Dateien liegen (Konzept, Variante C)

Stand 11.12.2026 · Entscheidung Torsten: **Variante C (Mischung)**. **Stufe 1 ist umgesetzt** (Issue 639): alle Anlagen der
Vorstands-App (Dokumente und Bilder an Aufgaben, Themen, Sitzungen und Tagesordnungspunkten) gehen nach Paperless, das Portal
speichert nur die Verknüpfung. Stufe 2 (Dateiordner) ist noch offen.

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
| Vereinsunterlagen (Freistellungsbescheid, Satzung …) | `tco.vereinsunterlagen` (nur Verknüpfung) | Paperless | bleibt (seit 27.12.2026, `docs/tco/vereinsunterlagen.md`) |
| Förderschreiben (erstelltes PDF, unterschriebene Fassung als Version) | `tco.foe_schreiben` (nur Verknüpfung) | Paperless | bleibt |

Schon in Paperless: FI-Belege, Mitgliederakte und Dokumenten-Upload, Dokumenteneingang, freigegebene Vorstandsprotokolle,
erzeugte PDFs (Rechnungen, Mahnungen, Abschluss, Haushalt, Rundschreiben-Archiv, Schlüsselbelege …), siehe
`modules/tco/server/paperless-kontexte.ts`.

### Warum einiges bleibt

- **Rundschreiben- und Aushang-Bilder** müssen ohne Anmeldung über eine Portal-Adresse erreichbar sein; schon verschickte
  Mails verweisen darauf. Ein Umzug bringt kaum Platz und riskiert kaputte Bilder.
- **Schadensfotos** sind Arbeitsmaterial und werden nach Frist automatisch gelöscht. Rechnungen und Angebote zu einer Meldung
  werden schon heute als Paperless-Dokument verknüpft.
- **Zuwendungsbestätigungen** brauchen das unveränderte Original samt Prüfsumme im Portal; die Kopie in Paperless gibt es bereits.

## Stufe 1: Vorstands-Anlagen nach Paperless (umgesetzt 11.12.2026)

Vorgabe Torsten: Das Portal speichert an Aufgabe, Thema, Sitzung bzw. Tagesordnungspunkt nur die Verknüpfung zum
Paperless-Dokument; Dateien lassen sich auf jedes dieser Elemente ziehen.

- **Ablagekontext** `vorstand.anlage` in der zentralen Paperless-Zuordnung (Administration → Schnittstellen → Paperless):
  Titel = Dateiname ohne Endung, Dokumenttyp **„Anhänge“**, Speicherpfad **„Vorstandsprotokolle“** (Wunsch Torsten),
  Korrespondent = Verein, Datum = Tag des Hochladens, Notiz „Anlage zu VS 2026/06 … – TOP „…“, hochgeladen von …“, Feld DOKID.
  Platzhalter `{von}` (wer hochgeladen hat) steht zur Verfügung, falls der Korrespondent die Person sein soll. Fehlen Dokumenttyp
  oder Speicherpfad in Paperless, wird trotzdem abgelegt (Warnung im Job-Protokoll) – bitte dort anlegen.
  Dokumente am Lauf der LSVS-Bestandsmeldung (`tco.lsvs_anlagen`, 27.12.2026) laufen durch denselben Ablagelauf, aber mit dem
  eigenen Kontext `lsvs.bestaetigung` (Speicherpfad „Mitglieder“).
- **Datenbank** (Migration 180): `paperless_id`, `ablage_fehler`, `ablage_versuch`, `ablage_am` an `tco.vs_anlagen` und
  `tco.vs_themen_anlagen`; Prüfregel: entweder Link (`url`) oder Datei (`inhalt` und/oder `paperless_id`).
- **Hochladen** (Knopf, Hineinziehen, Strg+V): die Datei wird angenommen und sofort im Hintergrund nach Paperless gegeben
  (`modules/tco/server/vorstand/anlagen-ablage.ts`). Erst mit bestätigter Dokumentnummer wird `inhalt` geleert. Ist Paperless
  nicht erreichbar oder noch nicht fertig, bleibt die Datei vorübergehend im Portal; der Job **„Vorstands-Anlagen in Paperless
  ablegen“** (`tco.vorstand.anlagen_ablage`, alle 15 Minuten) versucht es mit wachsendem Abstand (5, 10, 20 … Minuten, höchstens
  24 Stunden) erneut. Derselbe Job zieht die **bestehenden Anlagen** um. Von Hand („Jetzt ausführen“) ohne Wartezeit.
- **Dieselbe Datei nur einmal:** vor dem Hochladen sucht das Portal in Paperless nach der Prüfsumme (MD5 des Originals,
  bestätigt über die Metadaten); meldet Paperless ein Duplikat, wird das vorhandene Dokument verknüpft.
- **Dateitypen**, die Paperless nicht annimmt (ZIP, Audio, Video, unbekannte Binärdateien), bleiben mit Hinweis im Portal.
  Angenommen werden PDF, Bilder, Text, Office-Dateien und E-Mails (Tika).
- **Markdown und HTML bleiben im Portal.** Paperless erkennt den Typ am Inhalt; Markdown mit HTML-Tags hält es für
  `text/html` und lehnt es ab (HTTP 400 „File type text/html not supported“). Markdown-Anlagen sind die Quelldateien
  importierter Altprotokolle – das Protokoll selbst kommt beim Freigeben als PDF nach Paperless.
- **Kein Endlos-Neuversuch:** lehnt Paperless einen Dateityp ab („File type … not supported“), bleibt die Datei sofort
  dauerhaft im Portal (wie ZIP), statt täglich eine Warnung im Job zu erzeugen.
- **Anzeige:** hinter dem Dateinamen ein Symbol „in Paperless (Dokument …)“ bzw. ein Warnsymbol mit dem Grund, warum die Datei
  noch im Portal liegt.
- **Öffnen:** das Portal holt das **Original** aus Paperless und reicht es mit der bisherigen Rechteprüfung durch (Sitzung, Thema,
  Meine Aufgaben, Präsentationsfolien mit Bildern). Niemand braucht einen Paperless-Zugang. Gibt es das Dokument in Paperless
  nicht mehr, sagt die Meldung das.
- **Löschen** im Portal löst nur die Verknüpfung; das Dokument bleibt in Paperless.
- **Einplanen/Parken** (`themaZuordnen`, `topParken`) übernehmen nur die Verknüpfung, die Datei wird nicht erneut hochgeladen.
- **Hineinziehen auf jedes Element:** Sitzung (ganze Seite), jeder Tagesordnungspunkt, jedes Thema (Parkplatz-Tabelle und
  Themen in der Sitzung, Themen-Dialog), jede Aufgabe in „Meine Aufgaben“ und die geöffnete Aufgabe. Gleiche Ablagefläche
  und Meldung wie überall im Portal (`AblageFlaeche`, `@core/ablage`).
- **Sicherung:** Das Portal sichert Paperless nicht (Entscheidung Torsten 11.12.2026); die Paperless-Dokumente müssen auf
  dem Server bzw. NAS gesichert werden.
- Ohne eingerichtetes Paperless bleibt alles wie bisher im Portal.
- Tests: `server/test/tco_vorstand_anlagen_paperless.test.ts` (Paperless-Attrappe).
- **Ausnahme Folienbilder (13.12.2026):** In einer Folie hochgeladene Bilder (`art = 'BILD'`) gehen nicht nach Paperless,
  sondern – wenn eingerichtet – nach **Immich** (Schnittstelle `tco.immich`), sonst bleiben sie im Portal. Details:
  `docs/praesentation/README.md`, Abschnitt „Bild direkt in der Folie hochladen“.
- **Bilder zu Veranstaltungen (23.12.2026):** gehen im Vereinskalender direkt nach **Immich**, je Veranstaltung in ein eigenes
  Album, ohne Zwischenablage im Portal. Details: `docs/tco/vereinskalender.md`, Abschnitt „Bilder zu Veranstaltungen“.

## Stufe 2: Dateiordner für Medien (ca. 1,5–2 Tage)

- Kleiner Dateispeicher im Kern (`server/src/lib/dateispeicher.ts`): ablegen, lesen (mit Range für Videos), löschen über einen
  Schlüssel; in der Datenbank stehen nur Name, Typ, Größe, Prüfsumme und Schlüssel.
- Ordner über `DATEI_PFAD` (Standard `./data/dateien`), absolute Pfade wie `/mnt/nas/portal/dateien` möglich (siehe README, Windows: `docs/windows-docker.md`).
- Umzug: Hilfe-Videos, Anleitungen, Vereinsdokumente, „Was ist neu“-PDFs, Präsentationsvorlagen.
- Nebeneffekt: Videos lassen sich vorspulen, ohne dass das Portal die ganze Datei in den Speicher lädt.

## Sicherung

Das Backup des Stacks (`backup/backup.sh`) sichert die Portal- und die Paperless-**Datenbank**, nicht die Paperless-Dokumente.
Das bleibt so (Torsten, 11.12.2026: das Portal sichert Paperless nicht, es speichert nur die Verknüpfung). Die Dokumente sind
über die Sicherung des Servers bzw. NAS abzudecken.

## Offen

- Hochladen über den persönlichen Helfer-Link (ohne Anmeldung) gibt es nicht; nur „Meine Aufgaben“ kann Dateien anhängen.
