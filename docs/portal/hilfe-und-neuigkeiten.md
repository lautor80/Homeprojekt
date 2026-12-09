# Hilfe und Neuigkeiten (Erklärvideos und „Was ist neu“)

Seit 08.12.2026. Zwei Bausteine der Portalbasis, die jede App ohne eigenen Code nutzt. Ansehen darf beides jeder Angemeldete,
gepflegt wird mit dem Recht `core.hilfe:edit` unter **Administration → Einstellungen → Hilfe und Neuigkeiten**.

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
  Sie steht im Hilfe-Dialog unter dem Video („Anleitung (PDF)“, öffnet im neuen Tab) und in „Hilfe und Videos“. Hochladen,
  ersetzen und entfernen in der Pflege beim Eintrag.

## Was ist neu

- **Automatisch:** Neue Apps kommen aus der Versionsliste (`web/src/versionen.json`, erzeugt von `scripts/versionen.mjs` aus den
  Pull Requests in `main`). Es braucht dafür keinen Handgriff. Datum ist der Tag, an dem die App ins Portal kam.
- **Eigene Neuigkeiten:** für neue Funktionen in bestehenden Apps (Titel, Text, App, Datum). Ohne App sehen sie alle.
  Dazu kann ein **PDF** gehören (z. B. Infoblatt, höchstens 30 MB, seit 09.12.2026); in „Was ist neu“ steht dann „PDF öffnen“.
- **Pflege der automatischen:** Text in Alltagssprache dazuschreiben oder ausblenden (z. B. Apps nur für die Administration).
  Leerer Text und sichtbar = wieder ganz automatisch.
- **Wer sieht was:** nur Neuigkeiten zu Apps, die man im Menü hat.
- **Glocke in der Kopfzeile** mit der Zahl ungelesener Neuigkeiten der letzten 30 Tage. Solange es Ungelesenes gibt,
  **leuchtet die Glocke rot** (pulsierend; bei „Bewegung reduzieren“ ruhig). Gibt es etwas Neues, öffnet sich
  „Was ist neu“ nach der Anmeldung einmal von selbst. Was der Dialog gezeigt hat, gilt als gelesen – gemerkt je Benutzer auf dem
  Server (`core.neuigkeiten_gelesen`), also auch auf dem Handy. Je Neuigkeit: „App öffnen“ und, wenn es eins gibt, „Video ansehen“.
- Die Übersicht **Version …** im Benutzermenü (alle Änderungen mit Pull Requests) bleibt daneben bestehen.

## Technik

| Teil | Ort |
| --- | --- |
| Tabellen | `server/migrations/024_hilfe.sql` (`core.hilfe_videos`, `core.neuigkeiten`, `core.neuigkeiten_gelesen`), `025_hilfe_anleitung.sql` (PDF), `026_neuigkeit_pdf.sql` (PDF zur Neuigkeit) |
| API | `server/src/routes/hilfe.ts` (`/api/hilfe`, Videos, Neuigkeiten, gelesen) |
| Regeln (wer sieht was, was ist neu) | `web/src/hilfe.ts`, geprüft in `server/test/hilfe_regeln.test.ts` |
| Bereitstellung für die Oberfläche | `web/src/hilfeKontext.tsx` (`useHilfe`), um die Shell (`ShellMitHilfe`) |
| Knopf „Hilfe“, Video-Dialog, Hinweis beim ersten Öffnen | `web/src/components/HilfeVideos.tsx` |
| Fragezeichen in der Kopfzeile | `web/src/shell/Shell.tsx` |
| Band auf der Startseite | `web/src/pages/HomePage.tsx` |
| Glocke „Was ist neu“ | `web/src/shell/NeuigkeitenDialog.tsx`, `web/src/shell/Shell.tsx`, rotes Leuchten `web/src/shell/glocke.ts` |
| App und Pflege | `web/src/pages/HilfePage.tsx` |
| Hochladen von Dateien | `api.datei()` in `web/src/api.ts` (Binärdaten, Name im Kopf `x-dateiname`) – auch für Sicherungen |
