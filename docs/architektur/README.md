# Systemlandschaft als Architekturbild

Ein Bild für den schnellen Überblick: Wer greift worauf zu, welche Dienste laufen auf dem Heimserver und welche liegen im Internet.

![Systemlandschaft TC Oberthal](systemlandschaft.png)

| Bereich im Bild | Inhalt |
|---|---|
| Links | Benutzer (Mitglied, Vorstand, Trainer, Gast) mit Browser und Portal-App |
| Portalbasis | Steuerung und Überblick, Vorstandsarbeit, Bausteine, Jobs, Schnittstellen |
| Eigene Dienste | Paperless-ngx, Immich, n8n-Workflows, Sicherung (Kopia, DB-Backup), Laufzeit |
| Fachbereiche | Die Bereiche des Moduls `tco` mit ihren Apps |
| Externe Dienste | nuLiga, LSVSnet, SumUp, PayPal, Bank, Homepage, Facebook/Instagram, Mailserver, KI-Dienste, Nextcloud |
| Geplant | Gestrichelt: beschlossen oder im Konzept, aber noch nicht gebaut |

Die genaue Liste aller Apps, Workflows und Anbindungen steht in [`docs/landschaft/`](../landschaft/README.md) und wird dort automatisch aus dem Code erzeugt. Dieses Bild ist die verdichtete Sicht darüber und wird von Hand gepflegt.

## Aktualisieren

Das Bild entsteht aus `scripts/systemlandschaft.mjs`. Dort stehen die Kästen und Pfeile mit festen Koordinaten.

```bash
npm run doku:systemlandschaft          # HTML und PNG neu erzeugen (Playwright aus e2e/)
node scripts/systemlandschaft.mjs      # nur HTML
```

**Wann anpassen:** bei jeder Änderung, die das Bild berührt, im selben Pull Request:

- neue oder entfallene Anbindung an ein externes System (Administration → Schnittstellen → Anbindungen)
- neuer oder entfallener Dienst im Docker-Stack (`docker-compose.yml`) oder n8n-Workflow
- neuer Fachbereich auf der Startseite oder eine neue Funktion der Vorstandsarbeit, die dort als eigener Kasten stehen soll
- aus „Geplant“ wird „gebaut“

Eine einzelne neue App in einem bestehenden Fachbereich ändert das Bild nicht. Danach das PNG ansehen: keine Überlappungen, Pfeile enden an den Kästen.
