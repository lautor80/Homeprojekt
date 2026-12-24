# Systemlandschaft als Architekturbild

Ein Bild für den schnellen Überblick: Wer greift worauf zu, welche Dienste laufen auf dem Heimserver und welche liegen im Internet.

![Systemlandschaft TC Oberthal](systemlandschaft.png)

Die Logik folgt einer Referenzarchitektur: Benutzer → Portal (Fachbereiche nutzen gemeinsame Bausteine) → weitere Rechner im Heimnetz → Dienste im Internet, dazu Anmeldung und Freigaben. Der Inhalt ist 1:1 die Landschaft des TC Oberthal.

| Bereich im Bild | Inhalt |
|---|---|
| Links | Benutzer mit Browser und Portal-App, öffentliche Seiten ohne Anmeldung |
| Pangolin (Hetzner) | vorgelagerter Reverse Proxy im Internet: HTTPS, Zugriffsschutz, leitet `portal.tc-oberthal.de` zum Portal-Server und `ngx.tc-oberthal.de` zu Paperless, WireGuard-Tunnel ins Heimnetz |
| Portal-Server | Docker-Stack in Portainer (`https://portal.tc-oberthal.de`): Allgemein, Fachbereiche, Bausteine, Anmeldung, MCP-Server für Claude, Sicherung (Kopia), Anbindungen, Laufzeit-Container |
| Wiederverwendete Bausteine ①–⑧ | Anlagen-Rahmen, Paperless-Suche, Immich-Bilder, Mailversand, Jobs, PDF-Druck, Tabellen und Varianten, Push und Arbeitsvorrat. Jeder Fachbereich zeigt mit Nummern, welche er nutzt; die Pfeile zeigen, welches System dahinter liegt |
| Weitere Rechner (Heimnetz) | Paperless-ngx TCO (`192.168.178.105:8010`, extern `ngx.tc-oberthal.de`), n8n (`192.168.178.106:5678`) mit seinen Webhooks, Immich (Fotos: je Veranstaltung des Vereinskalenders ein Album, Auswahl für Beiträge und Folien; Zugang im Portal noch einzutragen) |
| Dienste im Internet | nuLiga, LSVSnet, SumUp, PayPal, Bank, Mailserver, Nextcloud (`cloud.tc-oberthal.de`), OpenAI, Claude, OSRM, WordPress/Facebook/Instagram |
| Claude · Konnektor | geht wie ein Browser über Pangolin zum MCP-Server `/api/mcp`; der prüft die Rechte und protokolliert jeden Aufruf ([MCP-Server](../portal/mcp-server.md)) |
| Unterer Teil | Homepage, Instagram und Claude im Detail: neun nummerierte Wege mit Stand und der automatische Lauf am Montag, erklärt in [Homepage: Datenaustausch](../tco/homepage-datenaustausch.md) |
| Gestrichelt | nicht eingerichtet oder geplant |

Die Adressen stammen aus Administration → Schnittstellen → Anbindungen im Live-Portal. Zugangsdaten gehören nie ins Bild. Die anderen Module (Vermietung, Euroflex, WCA) mit ihren eigenen Paperless- und n8n-Adressen sind bewusst nicht im Bild.

Die genaue Liste aller Apps, Workflows und Anbindungen steht in [`docs/landschaft/`](../landschaft/README.md) und wird dort automatisch aus dem Code erzeugt. Dieses Bild ist die verdichtete Sicht darüber und wird von Hand gepflegt.

## Aktualisieren

Das Bild entsteht aus `scripts/systemlandschaft.mjs`. Dort stehen die Kästen und Pfeile mit festen Koordinaten.

```bash
npm run doku:systemlandschaft          # HTML und PNG neu erzeugen (Playwright aus e2e/)
node scripts/systemlandschaft.mjs      # nur HTML
```

**Wann anpassen:** bei jeder Änderung, die das Bild berührt, im selben Pull Request:

- neue oder entfallene Anbindung an ein externes System (Administration → Schnittstellen → Anbindungen)
- neuer oder entfallener Dienst im Docker-Stack (`docker-compose.yml`) oder n8n-Workflow, geänderte Adresse einer Anbindung
- ein Fachbereich nutzt einen Baustein neu (Nummern im Fachbereich) oder ein neuer gemeinsamer Baustein entsteht
- neuer Fachbereich auf der Startseite oder eine neue Funktion der Vorstandsarbeit, die dort als eigener Kasten stehen soll
- ein Weg zwischen Portal, Homepage, Instagram und Claude oder der automatische Lauf ändert sich (dazu auch `docs/tco/homepage-datenaustausch.md`)
- aus „Geplant“ wird „gebaut“

Eine einzelne neue App in einem bestehenden Fachbereich ändert das Bild nicht. Danach das PNG ansehen: keine Überlappungen, Pfeile enden an den Kästen.
