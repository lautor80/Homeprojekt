# MCP-Server (nur lesend) für Claude

Seit 21.12.2026 hat jedes Modul einen eigenen **MCP-Server** (Model Context Protocol). Darüber kann Claude die Daten des Moduls
abfragen, auch während eines Gesprächs („Welche Aufträge sind noch nicht abgerechnet?“). Zuerst für **Euroflex** (`transport`),
derselbe Code bedient auch **TC Oberthal** (`tco`), Vermietung und WCA.

**Nur lesend:** Es gibt kein Werkzeug, das etwas ändert. Claude kann nur GET-Schnittstellen des Moduls aufrufen, immer mit den Rechten
des API-Schlüssels. Jeder Aufruf steht im Server-Log („MCP-Aufruf“ mit Schlüssel, Werkzeug, Pfad).

## Endpunkt

| | |
|---|---|
| Adresse | `https://<portal>/api/m/<modul>/mcp`, z. B. `/api/m/transport/mcp` |
| Anmeldung | API-Schlüssel des Moduls: `Authorization: Bearer pk_transport_…` |
| ohne Kopfzeile | Schlüssel im Pfad: `https://<portal>/api/m/transport/mcp/pk_transport_…` (im Log als `pk_***`) |
| Protokoll | MCP „Streamable HTTP“, zustandslos, Antworten als JSON (kein Ereignisstrom); `GET` → 405 |

## Werkzeuge

| Werkzeug | Was es tut |
|---|---|
| `uebersicht` | Bereiche des Moduls (erster Pfadteil, z. B. `auftraege`, `kontakte`) mit der Zahl der lesbaren Abfragen |
| `abfragen_suchen` | lesbare Abfragen nach Stichwort und/oder Bereich, mit Pfadparametern und nötigem Recht |
| `lesen` | führt eine Abfrage aus (`pfad`, z. B. `/auftraege/2026_0015`, dazu `parameter` als Query) und liefert JSON; Dateien (PDF) werden nur benannt, nicht übertragen; lange Antworten werden nach 60 000 Zeichen gekürzt |
| `handbuch` | nur bei Modulen mit Anwenderhandbuch (TC Oberthal): Kapitelliste, Suche, Text eines Kapitels |

Die Liste der Abfragen entsteht automatisch aus den Routen des Moduls – neue GET-Schnittstellen sind ohne Zutun sofort lesbar.
Angezeigt werden nur Abfragen, deren Recht der Schlüssel hat. Webhooks sind ausgenommen.

## Einrichten

1. **Schlüssel anlegen:** Administration → Schnittstellen → API-Schlüssel → Projekt „Euroflex“ (bzw. „TC Oberthal“), Name z. B.
   `claude`, **nur Anzeigerechte** (`…:display`) wählen. Den Schlüssel sofort kopieren – er wird nur einmal angezeigt.
2. **Verbindungstest:**
   ```bash
   curl -s -H "Authorization: Bearer $K" -H 'Content-Type: application/json' \
        -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' https://<portal>/api/m/transport/mcp
   ```
3. **In Claude (Web, Desktop, App):** Einstellungen → Konnektoren → Eigenen Konnektor hinzufügen, Name „Euroflex Portal“,
   URL mit Schlüssel im Pfad (`https://<portal>/api/m/transport/mcp/pk_transport_…`). Danach im Konnektor die Werkzeuge auf
   „Immer erlauben“ oder „Fragen“ stellen.
4. **In Claude Code:**
   ```bash
   claude mcp add --transport http euroflex https://<portal>/api/m/transport/mcp --header "Authorization: Bearer pk_transport_…"
   ```

Der Portalpfad muss von außen über HTTPS erreichbar sein (Reverse Proxy wie für das Portal selbst).

## Sicherheit

- Der Schlüssel gilt nur für sein Modul; ein Euroflex-Schlüssel öffnet den TC-Oberthal-Endpunkt nicht (403).
- Sperren oder neu erzeugen unter API-Schlüssel wirkt sofort, auch für den MCP-Server.
- Der Schlüssel im Pfad ist so geheim wie ein Kennwort: die Adresse nicht teilen. Wo der Client Kopfzeilen kann, Bearer nehmen.
- Offen für später: Anmeldung per OAuth statt Schlüssel, Prüfprotokoll der MCP-Aufrufe in der Datenbank statt nur im Server-Log,
  ausgewählte schreibende Werkzeuge mit Freigabe.

Technik: `server/src/mcp.ts`, Test `server/test/mcp.test.ts`.
