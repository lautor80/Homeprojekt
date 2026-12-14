# Hilfe und Neuigkeiten (Erklärvideos und „Was ist neu“)

Seit 08.12.2026. Zwei Bausteine der Portalbasis, die jede App ohne eigenen Code nutzt. Ansehen darf beides jeder Angemeldete,
gepflegt wird mit dem Recht `core.hilfe:edit` unter **Administration → Einstellungen → Hilfe und Neuigkeiten**.

**Anwenderhandbuch** (seit 13.12.2026): Kapitel je App, am Knopf „Hilfe“ und als PDF – siehe [anwenderhandbuch.md](anwenderhandbuch.md).

## Erklärvideos

- **App „Hilfe und Videos“** (`/hilfe`, im Menü über der Administration und im Benutzermenü): alle Videos, die man sehen darf,
  nach App gruppiert, mit Suche; darunter alle Neuigkeiten.
- **Knopf „Hilfe“** im Kopf jeder App (`AppPage`): erscheint von selbst, sobald es zu dieser App ein Video gibt – auch auf
  Unterseiten (z. B. `/tco/spielberichte/12` gehört zu `/tco/spielberichte`). Mehrere Videos stehen im Dialog zur Auswahl.
- **Wer sieht was:** Ein Video ohne App sehen alle. Ein Video zu Apps sehen alle, die eine dieser Apps im Menü haben – es gilt
  dieselbe Regel wie für das Menü (Rechte und Funktionsschalter).
- **Hochladen:** Titel, Beschreibung, Apps (Mehrfachauswahl aus allen Apps des Portals), Reihenfolge und die Datei. Am besten
  MP4 (H.264), höchstens 200 MB. Die Datei liegt in der Datenbank (`core.hilfe_videos`) und ist damit in jeder Sicherung.
  Abgespielt wird stückweise (HTTP-Range), damit Safari und das iPhone spulen können.
- Die Videos im TCO-Stil entstehen wie das Imagevideo ([docs/imagevideo](../imagevideo/)).

## Hilfe gut sichtbar (seit 08.12.2026)

- **Fragezeichen in der Kopfzeile** (neben der Glocke), auf jeder Seite und auch auf dem Handy: öffnet die Hilfe zur
  geöffneten App, gibt es keine, die App „Hilfe und Videos“.
- **Hinweis beim ersten Öffnen** einer App, zu der es Hilfe gibt: „Neu hier? … Video ansehen“ über dem Inhalt. Einmal je
  Benutzer und App – Ansehen oder Schließen merkt ihn auf dem Server (`core.neuigkeiten_gelesen`, Schlüssel `hilfe:<pfad>`).
  In Browsertests (`navigator.webdriver`) erscheint er nicht.
- **Knopf „Hilfe“** im Kopf der App wandert nicht mehr ins „…“-Menü – auf dem Handy bleibt er sichtbar.
- **Startseite:** Band „Erklärvideos und Anleitungen“ unter dem Arbeitsvorrat, sobald es zu den eigenen Apps Hilfe gibt.
- **Anleitung als PDF:** Zu jedem Eintrag kann eine Schulungsunterlage als PDF gehören (höchstens 30 MB), auch ohne Video.
  Hochladen, ersetzen und entfernen in der Pflege beim Eintrag.
- **Video und PDF getrennt (seit 09.12.2026):** Jede Kachel in „Hilfe und Videos“ hat eigene Knöpfe „Video ansehen“ und
  „Anleitung (PDF)“. Das PDF öffnet **nicht mehr im neuen Tab**, sondern im Standard-PDF-Dialog des Portals (`PdfDialog`,
  über `AnleitungDialog`/`AnleitungKnopf` in `web/src/components/HilfeVideos.tsx`) mit Drucken, Teilen (Handy),
  Herunterladen und **Schließen** – aus der installierten App gab es im Tab-Vollbild keinen Rückweg. Im Video-Dialog steht
  „Anleitung (PDF)“ im Fuß; die Anleitung legt sich darüber, Schließen führt zum Video zurück. Gibt es zu einer App nur ein
  PDF, öffnet der Hinweis „Anleitung öffnen“ direkt den PDF-Dialog. Dasselbe gilt für „PDF öffnen“ bei Neuigkeiten und
  „Anleitung öffnen“ in der Pflege.

## Massenupload und Zuordnung in der Tabelle (seit 09.12.2026)

- **Viele Dateien auf einmal:** In der Pflege Videos (MP4, M4V, WebM, MOV) und PDF-Anleitungen ins Ablagefeld ziehen oder
  anklicken und mehrere auswählen. Sie werden nacheinander hochgeladen; darunter steht je Datei, was passiert ist.
- **Zuordnung über den Dateinamen** (`server/src/lib/hilfe-dateien.ts`):
  1. **Gleicher Dateiname** (Groß-/Kleinschreibung egal) = **neue Version**: die Datei des vorhandenen Eintrags wird ersetzt,
     die alte ist damit gelöscht. Gibt es den Namen mehrfach (alte Doppel), bleibt der zuletzt geänderte Eintrag; bei den
     übrigen wird die Datei entfernt, leere Einträge werden gelöscht.
  2. **Gleicher Name ohne Endung** (`TCO_Schulung_Platz_buchen.mp4` und `.pdf`) = ein Eintrag mit Video und Anleitung.
  3. Sonst ein **neuer Eintrag**; Titel aus dem Dateinamen („TCO_Erklaervideo_Platz_buchen“ → „Erklärvideo Platz buchen“).
- **App-Vorschlag:** Steht der Name einer App im Dateinamen (`…_Platz_buchen` → „Platz buchen“), wird ein neuer Eintrag ihr
  gleich zugeordnet (`appsVorschlagen` in `web/src/hilfe.ts`). Namensregel: `TCO_<Art>_<App>.mp4/.pdf`, Art = Erklaervideo,
  Schulung oder Marketing.
- **Tabelle:** Alle Einträge als Tabelle (Filter und Sortierung im Spaltenkopf). Apps werden **direkt in der Zeile** zugeordnet
  (Mehrfachauswahl, sofort gesichert). Symbole je Zeile: Video ansehen, Anleitung öffnen, Bearbeiten, Anleitung entfernen, Löschen.
- **Drag & Drop überall auf der Seite:** Auch die Dateifelder in „Einzeln hinzufügen“, „Bearbeiten“ und bei Neuigkeiten (PDF)
  nehmen Dateien per Ziehen an (gemeinsames Ablagefeld `AblageFlaeche` aus `web/src/ablage.tsx`).

### Hochladen per Skript (eigener Rechner, Claude)

Das Portal läuft beim Verein, eine Claude-Sitzung in der Cloud erreicht es nicht. Vom eigenen Rechner aus (auch aus Claude
Desktop bzw. Claude Code dort) geht es mit einem API-Schlüssel:

1. **Administration → API-Schlüssel → Anlegen**, Projekt **„Basis“**, Recht **„Hilfe und Neuigkeiten pflegen“**. Ein Schlüssel der
   Basis gilt nur für `/api/hilfe/…` (`KERN_API_PFADE` in `server/src/auth.ts`); vergeben werden dürfen nur Kernrechte mit
   `api: true` (`server/src/permissions.ts`).
2. Ordner hochladen:
   ```bash
   PORTAL_URL=https://portal.tc-oberthal.de PORTAL_API_KEY=pk_core_… node scripts/hilfe-hochladen.mjs ~/Videos/TCO --probe   # nur auflisten
   PORTAL_URL=https://portal.tc-oberthal.de PORTAL_API_KEY=pk_core_… node scripts/hilfe-hochladen.mjs ~/Videos/TCO
   ```
   Einzelne Datei mit curl: `curl -H "Authorization: Bearer pk_core_…" -H "x-dateiname: TCO_Schulung_Platz_buchen.pdf"
   -H "Content-Type: application/pdf" --data-binary @TCO_Schulung_Platz_buchen.pdf https://…/api/hilfe/dateien`
   Liegt im Ordner eine `katalog.json` (`{ filme: [{ name, pfad, titel, … }] }`, `name` = Dateiname ohne Endung, wie im Projektordner
   „Videos“), nimmt das Skript App-Pfad und Titel neuer Einträge von dort.
3. Apps in der Tabelle prüfen bzw. zuordnen.

Schnittstelle: `POST /api/hilfe/dateien` – Rumpf = die Datei, Name im Kopf `x-dateiname` (URL-kodiert), Typ aus
`Content-Type` oder der Endung; `?pfade=/tco/platz,/tco/x` und `?titel=…` gelten nur für neu angelegte Einträge. Antwort:
`{ id, titel, aktion: neu | ersetzt | ergaenzt, doppelte, text }`. Änderungsbeleg „Massenupload <Datei>“.

## Vereinsdokumente (seit 09.12.2026)

Satzung, Beitrags- und Platzordnung, Protokolle der Mitgliederversammlung und ähnliche Unterlagen stehen in **Hilfe und Videos**
in einem eigenen Bereich **„Vereinsdokumente“** ganz oben – getrennt von den Erklärvideos. Gleich gruppiert: zuerst „Für alle“,
dann je App. Kachel mit **Öffnen (PDF)**; das PDF öffnet im eigenen Dialog (Drucken, Teilen, Herunterladen). Die Suche oben gilt
für beide Bereiche.

- **Wer sieht was:** wie bei der Hilfe – ohne App alle Angemeldeten, mit Apps nur, wer eine dieser Apps im Menü hat
  (z. B. Vorstandsunterlagen an die App *Vorstandssitzungen* hängen).
- **Nicht am Knopf „Hilfe“:** Vereinsdokumente erscheinen weder am Fragezeichen der App noch im Hinweis beim ersten Öffnen
  noch im Band „Erklärvideos und Anleitungen“ auf der Startseite.
- **Pflege** (*Administration → Einstellungen → Hilfe und Neuigkeiten*, Reiter *Erklärvideos und Dokumente*): Spalte **Bereich**
  (*Hilfe zu Apps* / *Vereinsdokument*) direkt in der Tabelle umstellen; im Dialog ebenso. Neben *Einzeln hinzufügen* wählt
  **„Neu als“**, als was abgelegte Dateien neu angelegt werden (Massenupload; vorhandene Einträge behalten ihren Bereich).
  Per Skript: `POST /api/hilfe/dateien?art=dokument`.
- **Neue Fassung:** gleiche Datei erneut hochladen (gleicher Dateiname = ersetzt) oder im Dialog *Bearbeiten* ein neues PDF wählen.
- **Hinweis Vertraulichkeit:** Die Sichtbarkeit folgt dem Menü in der Oberfläche; das PDF selbst kann jeder Angemeldete abrufen,
  der die Adresse kennt. Wirklich Vertrauliches (z. B. Vorstandsprotokolle mit Personaldaten) gehört in die Vorstandssitzungen.
- Technik: Spalte `art` (`hilfe` | `dokument`) in `core.hilfe_videos` (`server/migrations/028_hilfe_dokumente.sql`),
  Regel `istDokument` in `web/src/hilfe.ts`, Liste `dokumente` in `web/src/hilfeKontext.tsx`; Tests `server/test/hilfe.test.ts`,
  `server/test/hilfe_regeln.test.ts`, `e2e/tests/hilfe.spec.ts`.

## Einzelne Einträge ausblenden und Listenformat (seit 09.12.2026)

- In der Pflege (Administration → Einstellungen → Hilfe und Neuigkeiten) lässt sich jedes Erklärvideo, jede Anleitung und jedes
  Vereinsdokument über das Augen-Symbol einzeln **ausblenden** und wieder einblenden, ohne es zu löschen. Ausgeblendete Einträge
  erscheinen nur noch in der Pflege (Kennzeichen „ausgeblendet“), nicht in „Hilfe und Videos“, nicht am Knopf „Hilfe“ und nicht im
  Hinweis beim ersten Öffnen einer App. Neuigkeiten konnten schon vorher ausgeblendet werden. Spalte `core.hilfe_videos.ausgeblendet`
  (Migration 029), `PUT /api/hilfe/videos/:id/ausgeblendet`.
- „Hilfe und Videos“ und „Was ist neu“ zeigen ihre Einträge im Format der Liste des Vereinskalenders: Datumsblock links (bei Videos
  und Dokumenten der Stand, bei Neuigkeiten das Datum), fetter Titel mit Infozeile, Knöpfe rechts. Erklärvideos und Dokumente je App
  ein Abschnitt, Neuigkeiten je Monat ein Abschnitt (`web/src/components/HilfeListe.tsx`, Styles `portal-hl__…` in `hilfe.css`).

## Was ist neu

- **Automatisch:** Neue Apps kommen aus der Versionsliste (`web/src/versionen.json`, erzeugt von `scripts/versionen.mjs` aus den
  Pull Requests in `main`). Es braucht dafür keinen Handgriff. Datum ist der Tag, an dem die App ins Portal kam.
- **Eigene Neuigkeiten:** für neue Funktionen in bestehenden Apps (Titel, Text, App, Datum). Ohne App sehen sie alle.
  Dazu kann ein **PDF** gehören (z. B. Infoblatt, höchstens 30 MB, seit 09.12.2026); in „Was ist neu“ steht dann „PDF öffnen“ (eigener, schließbarer PDF-Dialog).
- **Pflege der automatischen:** Text in Alltagssprache dazuschreiben oder ausblenden (z. B. Apps nur für die Administration).
  Leerer Text und sichtbar = wieder ganz automatisch.
- **Wer sieht was:** nur Neuigkeiten zu Apps, die man im Menü hat.
- **Glocke in der Kopfzeile** mit der Zahl ungelesener Neuigkeiten der letzten 30 Tage. Solange es Ungelesenes gibt,
  **leuchtet die Glocke rot** (pulsierend; bei „Bewegung reduzieren“ ruhig). Gibt es etwas Neues, öffnet sich
  „Was ist neu“ nach der Anmeldung einmal von selbst. Was der Dialog gezeigt hat, gilt als gelesen – gemerkt je Benutzer auf dem
  Server (`core.neuigkeiten_gelesen`), also auch auf dem Handy. Je Neuigkeit: „App öffnen“ und, wenn es eins gibt, „Video ansehen“.
- **Persönliche Meldungen** (seit 09.12.2026): Module können einem einzelnen Benutzer etwas melden, z. B. Cockpit-Abos und
  Kennzahl-Alarme (`docs/tco/cockpits.md`). Sie stehen nur bei diesem Benutzer unter der Glocke, markiert mit „für dich“, und
  bleiben 60 Tage. Kommt derselbe Anlass wieder (z. B. ein Alarm schlägt erneut an), wird die Meldung erneuert und ist wieder
  ungelesen. Keine Mail, kein Push. Technik: `core.benachrichtigungen` (Migration 027), `server/src/lib/benachrichtigung.ts`
  (`benachrichtigen(userId, {schluessel, titel, text, pfad})`), ausgeliefert mit `GET /api/hilfe` als `persoenlich`.
- Die Übersicht **Version …** im Benutzermenü (alle Änderungen mit Pull Requests) bleibt daneben bestehen.

## Technik

| Teil | Ort |
| --- | --- |
| Tabellen | `server/migrations/024_hilfe.sql` (`core.hilfe_videos`, `core.neuigkeiten`, `core.neuigkeiten_gelesen`), `025_hilfe_anleitung.sql` (PDF), `026_neuigkeit_pdf.sql` (PDF zur Neuigkeit), `028_hilfe_dokumente.sql` (Bereich Vereinsdokument) |
| API | `server/src/routes/hilfe.ts` (`/api/hilfe`, Videos, Neuigkeiten, gelesen, Massenupload `/api/hilfe/dateien`) |
| Massenupload: Zuordnung über den Dateinamen | `server/src/lib/hilfe-dateien.ts`, Skript `scripts/hilfe-hochladen.mjs` |
| Regeln (wer sieht was, was ist neu) | `web/src/hilfe.ts`, geprüft in `server/test/hilfe_regeln.test.ts` |
| Bereitstellung für die Oberfläche | `web/src/hilfeKontext.tsx` (`useHilfe`), um die Shell (`ShellMitHilfe`) |
| Knopf „Hilfe“, Video-Dialog, Hinweis beim ersten Öffnen | `web/src/components/HilfeVideos.tsx` |
| Fragezeichen in der Kopfzeile | `web/src/shell/Shell.tsx` |
| Band auf der Startseite | `web/src/pages/HomePage.tsx` |
| Glocke „Was ist neu“ | `web/src/shell/NeuigkeitenDialog.tsx`, `web/src/shell/Shell.tsx`, rotes Leuchten `web/src/shell/glocke.ts` |
| App und Pflege | `web/src/pages/HilfePage.tsx` |
| Hochladen von Dateien | `api.datei()` in `web/src/api.ts` (Binärdaten, Name im Kopf `x-dateiname`) – auch für Sicherungen |
