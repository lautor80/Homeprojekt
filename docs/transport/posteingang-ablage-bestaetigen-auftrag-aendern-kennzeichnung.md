# Posteingang: Ablage bestätigen, Auftrag ändern, Kennzeichnung

**Keine automatische Ablage mehr:** auch eindeutige Treffer ab der Schwelle stehen als Vorschlag in der Prüfliste; abgelegt wird erst mit **Ablage bestätigen** (`POST /eingang/vorgaenge/:id/ablegen`, ohne `dokumente` = alle offenen). Wer bestätigt hat, steht am Vorgang (`abgelegt_von`, Migration 019); die Liste kennzeichnet **Abgelegt · Auftrag** (grün), früher **Automatisch abgelegt · Auftrag** (blau, mit Hinweis „bitte prüfen“), **Vorschlag**, **Ignoriert**; Filter „Abgelegt“. **Auftrag ändern** bei abgelegten E-Mails (`POST /eingang/vorgaenge/:id/auftrag`): Dateien im Ablageordner werden aus `<alter Auftrag>/Eingang` entfernt und in `<neuer Auftrag>/Eingang` gelegt, Paperless-Dokumente am neuen Auftrag verknüpft (Felder in Paperless bleiben). Tests `transport_eingang`

**„Ablage in Paperless“ und „E-Mail danach löschen“ (22.12.2026):** Der Knopf richtet sich nach dem Ablageziel (`ablageziel` in
`GET /eingang/vorgaenge/:id`): *paperless* → **Ablage in Paperless**, *lokal* → wie bisher. Mit dem Häkchen **E-Mail danach löschen**
(`rest_loeschen` in `POST …/ablegen`) werden nicht abgelegte Dateien wie bei „Ignorieren“ verworfen (Inhalt gelöscht), der Vorgang
wird abgeschlossen und verlässt die Prüfliste – nur, wenn alle gewählten Dateien abgelegt sind. Der Vorgang selbst bleibt unter
„Abgelegt“ (Auftrag ändern, keine doppelte Einlesung), Outlook bleibt unberührt.
