# Posteingang: Reiter „Posteingang“, vormerken und gesammelt übergeben

Die App *Posteingang* hat zwei Reiter mit demselben Layout: **Posteingang** (zuerst) und **Prüfliste** (wie bisher). Im Reiter *Posteingang* wird nichts automatisch abgelegt: je E-Mail Vorschlag, Begründung und Kandidaten prüfen, Auftrag und Dateien ändern und **Vormerken** (Kennzeichnung „Vorgemerkt · Auftrag“, *Vormerkung aufheben*); **„An Paperless übergeben“** bzw. bei Ablageziel *lokal* „Gesammelt am Auftrag ablegen“ legt alle vorgemerkten E-Mails in einem Schritt ab (`POST /eingang/uebergabe`, Migration 022). „Posteingang abrufen“ bewertet vorgemerkte E-Mails nicht neu.

**Outlook:** E-Mails werden **nicht mehr in andere Ordner verschoben**, nur als **gelesen** markiert; abgerufen werden nur ungelesene – dazu den n8n-Workflow [`euroflex-maileingang.json`](../n8n/euroflex-maileingang.json) **neu importieren**. Tests `transport_eingang`, `n8n_euroflex_maileingang`, `transport_posteingang_reiter`
