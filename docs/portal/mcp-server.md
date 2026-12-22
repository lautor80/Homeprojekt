# MCP-Server (nur lesend) für Claude

Seit 21.12.2026 hat das Portal einen **MCP-Server** (Model Context Protocol). Darüber kann Claude die Daten abfragen, auch im
Gespräch oder per Diktat in der Handy-App („Wie hoch ist der Wert der offenen Euroflex-Aufträge?“). **Ein** Konnektor in Claude
reicht für alle Module, für die man einen Schlüssel mitgibt, z. B. Euroflex (`transport`) und TC Oberthal (`tco`).

**Nur lesend:** Es gibt kein Werkzeug, das etwas ändert. Claude kann nur GET-Schnittstellen der Module aufrufen, immer mit den
Rechten des jeweiligen API-Schlüssels. Jeder Aufruf steht im Server-Log („MCP-Aufruf“ mit Modul, Schlüssel, Werkzeug, Pfad).

## Endpunkte

| | |
|---|---|
| ganzes Portal | `https://<portal>/api/mcp` – ein oder mehrere API-Schlüssel (je Modul einer), durch Komma getrennt |
| ein Modul | `https://<portal>/api/m/<modul>/mcp`, z. B. `/api/m/transport/mcp` – ein Schlüssel dieses Moduls |
| Anmeldung | `Authorization: Bearer pk_transport_…,pk_tco_…` |
| ohne Kopfzeile | Schlüssel im Pfad: `https://<portal>/api/mcp/pk_transport_…,pk_tco_…` (im Log als `pk_***`) |
| Protokoll | MCP „Streamable HTTP“, zustandslos, Antworten als JSON; `GET` → 405 |
| Schalter | `MCP` in der Stack-Datei, Vorgabe `true`; `MCP=false` schaltet alle Endpunkte ab (404) |

## Werkzeuge

Beim Endpunkt für das ganze Portal haben alle Werkzeuge den Parameter `modul`.

| Werkzeug | Was es tut |
|---|---|
| `uebersicht` | Bereiche je Modul (erster Pfadteil, z. B. `auftraege`, `kontakte`, `mitglieder`) mit der Zahl der lesbaren Abfragen |
| `abfragen_suchen` | lesbare Abfragen nach Stichwort und/oder Bereich, mit Pfadparametern und nötigem Recht |
| `lesen` | führt eine Abfrage aus (`pfad`, z. B. `/auftraege/2026_0015`, dazu `parameter` als Query) und liefert JSON; Dateien (PDF) werden nur benannt; lange Antworten werden nach 60 000 Zeichen gekürzt |
| `handbuch` | nur bei Modulen mit Anwenderhandbuch (TC Oberthal, Euroflex): Kapitelliste, Suche, Text eines Kapitels |

### Listen im Server auswerten (seit 22.12.2026)

Lange Listen (z. B. alle Euroflex-Aufträge aller Jahre) passen nicht in 60 000 Zeichen. Darum kann `lesen` Listen selbst
auswerten, bevor es antwortet. Das gilt für **jede** Abfrage, die eine Liste liefert, ohne Änderung an den Modulen.

| Angabe | Wirkung | Beispiel |
|---|---|---|
| `filter` | nur passende Einträge. Wert oder Liste von Werten; `null` = leer; `"!Wert"` = ungleich (`"!"` = nicht leer); `"~Text"` = enthält; Groß/klein egal; verschachtelte Felder mit Punkt | `{"status": "Offen", "kunde": "~globus"}` |
| `felder` | nur diese Felder je Eintrag | `["auftragsnr", "kunde", "vk"]` |
| `gruppieren` | Anzahl je Wert eines Feldes, größte Gruppe zuerst | `"status"` |
| `summe` | Zahlenfelder summieren, gesamt und je Gruppe | `["vk"]` |
| `anzahl` | `true`: nur Anzahl, Summen und Gruppen, keine Einträge | `true` |
| `grenze` | höchstens so viele Einträge | `20` |

Die Antwort ist dann `{ "anzahl": …, "von": …, "summe": …, "gruppen": […], "eintraege": […] }` (`von` = Einträge vor dem
Filter). Ohne diese Angaben bleibt die Antwort wie bisher.

Beispiel „Wie viele Euroflex-Aufträge sind offen, und was ist ihr Wert?“:
`pfad` `/auftraege`, `parameter` `{"jahr": "ALL"}`, `filter` `{"status": "Offen"}`, `summe` `["vk"]`, `anzahl` `true`.
Offen heißt wie in der Auftragsliste: weder fakturiert noch ohne Rechnung abgeschlossen.

Die Liste der Abfragen entsteht automatisch aus den Routen der Module – neue GET-Schnittstellen sind ohne Zutun sofort lesbar.
Angezeigt werden nur Abfragen, deren Recht der Schlüssel hat. Webhooks sind ausgenommen.

## Anleitung: einrichten in zwei Schritten

Im Repository und in der Stack-Datei steht **kein** Schlüssel – das Repository könnte öffentlich sein. Der Schlüssel entsteht im
Portal und geht nur in den Konnektor bei Claude.

**Schritt 1 – Portal aktualisieren (Portainer)**

1. Stacks → Portal-Stack → Editor. Im Dienst `portal` unter `environment` steht nach dem Update `MCP: ${MCP:-true}`.
   Nichts eintragen – nur wer ihn abschalten will, setzt unter „Environment variables“ `MCP` = `false`.
   (Wer die Stack-Datei von Hand pflegt: die Zeile `MCP: ${MCP:-true}` nach `KOMPRESSION` ergänzen.)
2. „Re-pull image and redeploy“ → Update the stack. Prüfen: `https://<portal>/api/health` zeigt den neuen Stand.
3. Der Reverse Proxy muss `/api/` wie bisher durchreichen – nichts zu ändern.

**Schritt 2 – Schlüssel anlegen und in Claude eintragen**

1. Portal: Administration → Schnittstellen → API-Schlüssel → **Neu**, Projekt „Euroflex“, Name `claude`, nur Anzeigerechte
   (`…:display`), z. B. Aufträge anzeigen, Abrechnungsstatus sehen, Kontakte anzeigen. Schlüssel kopieren – er wird nur einmal angezeigt.
2. Dasselbe für Projekt „TC Oberthal“, wenn Claude auch den Verein lesen soll.
3. Verbindungstest (optional, im Terminal):
   ```bash
   curl -s -H "Authorization: Bearer $K1,$K2" -H 'Content-Type: application/json' \
        -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"uebersicht","arguments":{}}}' \
        https://<portal>/api/mcp
   ```
4. Claude (Web oder Desktop): Einstellungen → Konnektoren → Eigenen Konnektor hinzufügen. Name „Portal“, URL
   `https://<portal>/api/mcp/<Schlüssel Euroflex>,<Schlüssel TCO>` – ohne Leerzeichen. Speichern, verbinden.
5. Am Konnektor die Werkzeuge auf „Immer erlauben“ stellen (alle nur lesend). Der Konnektor gilt fürs ganze Konto, also auch in
   der Handy-App und im Sprachmodus.
6. Test: „Gib mir eine Übersicht, was du im Portal lesen kannst.“ – dann z. B. „Welche Euroflex-Aufträge sind noch nicht abgerechnet?“

Claude Code statt Konnektor:
```bash
claude mcp add --transport http portal https://<portal>/api/mcp --header "Authorization: Bearer pk_transport_…,pk_tco_…"
```

## Sicherheit

- Jeder Schlüssel gilt nur für sein Modul; ein Euroflex-Schlüssel öffnet keine Daten von TC Oberthal.
- Sperren oder neu erzeugen unter API-Schlüssel wirkt sofort, auch für den MCP-Server. Danach die URL im Konnektor anpassen.
- Die Konnektor-URL enthält die Schlüssel und ist so geheim wie ein Kennwort: nicht teilen, nicht in Dokumente kopieren.
- Ungültige Schlüssel zählen wie überall: nach 20 Fehlversuchen je IP 15 Minuten Pause.
- Offen für später: Anmeldung per OAuth statt Schlüssel in der URL, Prüfprotokoll der MCP-Aufrufe in der Datenbank statt nur im
  Server-Log, ausgewählte schreibende Werkzeuge mit Freigabe.

Technik: `server/src/mcp.ts`, Tests `server/test/mcp.test.ts` und `server/test/mcp_auswerten.test.ts`.
