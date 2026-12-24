# Homepage, Instagram und Claude: Datenaustausch mit dem Portal

Stand 23.12.2026. Gesamtüberblick, wie www.tc-oberthal.de (WordPress), das Portal, Instagram und Claude zusammenspielen.
Das Bild dazu ist der untere Teil der [Systemlandschaft](../architektur/README.md); die Nummern sind dieselben.

![Systemlandschaft mit Detail Homepage, Instagram und Claude](../architektur/systemlandschaft.png)

**Grundregel:** Das Portal ist führend für Vereinsdaten. Weichen Homepage und Portal ab, gilt das Portal.

## Wege im Überblick

| Nr. | Von → nach | Was | Technik | Stand |
|---|---|---|---|---|
| 1 | Claude → Portal | Claude liest Preise, Beiträge, Termine, Ergebnisse, Mitgliederzahl | MCP-Server `/api/mcp` | in Betrieb, Konnektor zurzeit nur lesend |
| 2 | Claude → Homepage | Claude trägt diese Werte in die Seiten ein | WordPress-Editor im Chrome des Benutzers, mit dessen Anmeldung | nur noch Ersatzweg, wenn Weg 3 nicht reicht |
| 3 | Claude → Homepage | Seiten, Beiträge, Bilder, Vorlagen und Menüs lesen und ändern | MCP: Plugins „MCP Adapter“ und „TCO Claude Seiten“, `/wp-json/tco-claude/mcp` | in Betrieb seit 22.12.2026, Standardweg für alle Änderungen durch Claude |
| 4 | Homepage → Portal | Besucher wechseln ins Portal: Platzbuchung, Mitglied werden, Schnuppertraining, Anmeldung zu Terminen | Links; seit 23.12.2026 erklärt die Seite [Vereinsportal](https://www.tc-oberthal.de/vereinsportal/) Portal und Registrierung | in Betrieb |
| 5 | Portal → Homepage (Homepage holt) | Termine, Mitmachen-Knöpfe, Ergebnisse, Sponsoren | Plugin „TCO Portal“, öffentliche Abfragen `/api/m/tco/homepage/…` | gebaut, alle vier Schalter im Portal aus (geprüft 23.12.2026) |
| 6 | Portal → Homepage | freigegebene Beiträge mit Bildern, auch einzeln gewählt aus dem Immich-Album einer Veranstaltung | WordPress-REST `/wp-json/wp/v2/posts`, `/media` | Zugang eingerichtet, Aufbau und Kategorien wie auf der neuen Homepage (22.12.2026); noch kein echter Beitrag übertragen |
| 7 | Portal → Instagram und Facebook | dieselben Beiträge mit denselben Bildern | Graph-Schnittstelle von Meta | gebaut, Zugang nicht eingerichtet (Stand 21.12.2026), noch nicht mit echten Konten erprobt |
| 8 | Instagram → n8n → Homepage | neue Instagram-Beiträge mit allen Bildern | n8n-Ablauf, stündlich | Konzept, noch nicht gebaut |
| 9 | Instagram → Homepage | Beiträge mit Text und Bildern | Claude liest das Vereinskonto im Chrome des Benutzers und legt die Beiträge über Weg 3 an | in Betrieb, nur auf Auftrag |

**Heute gilt also:** Laufende Zahlen kommen über Claude auf die Homepage (1 und 3), jeden Montag automatisch und
zusätzlich auf Auftrag. Instagram-Beiträge (9) kommen nur auf Auftrag.

## Automatischer Lauf am Montag

| | |
|---|---|
| Wann | jeden Montag um 14 Uhr deutscher Zeit, zum ersten Mal am 28.12.2026 |
| Womit | geplante Aufgabe in Claude, Skill „TCO Homepage aktualisieren“; kein Chrome und kein eingeschalteter Rechner nötig |
| Was | gleicht die fünf Bereiche unten mit dem Portal ab (1) und trägt nur geänderte Werte ein (3), das Layout bleibt |
| Was nicht | Instagram, neue Seiten, Löschen. Zweifelsfälle bleiben unverändert und werden gemeldet |
| Datum | „Zuletzt aktualisiert am“ auf der Startseite und im Fuß aller Seiten, aus einer gemeinsamen Vorlage. Es wird nur gesetzt, wenn alle fünf Bereiche geprüft werden konnten |

## Die beiden MCP-Server

| | Portal | Homepage |
|---|---|---|
| Adresse | `https://portal.tc-oberthal.de/api/mcp` | `https://www.tc-oberthal.de/wp-json/tco-claude/mcp` |
| Läuft in | Portal-Container `app` (`server/src/mcp.ts`, `server/src/oauth.ts`) | WordPress, Plugins „MCP Adapter“ und „TCO Claude Seiten“ |
| Anmeldung | OAuth mit Freigabe je Funktion oder API-Schlüssel je Modul | Schlüssel aus WordPress (Werkzeuge → Claude-Zugang) |
| Darf | lesen; schreiben nur über OAuth, soweit freigegeben | Seiten, Beiträge, Bilder, Vorlagen und Menüs lesen und ändern (seit Plugin-Fassung 1.1.0); kein Löschen, keine Benutzer, Einstellungen, Plugins oder PDF-Dateien |
| Rechte | die des Benutzers, eingeschränkt auf die Freigabe | die der Person, die den Schlüssel erzeugt hat |
| Nachweis | Administration → Schnittstellen → Claude-Zugriff | Revisionen der Seiten, Beiträge und Vorlagen in WordPress |
| Abschalten | Zugriff entziehen oder `MCP=false` | Zugang löschen oder Plugin deaktivieren |

Der Weg zum Portal führt wie bei jedem Browser über Pangolin (HTTPS, dann WireGuard-Tunnel ins Heimnetz). Die Homepage liegt
außerhalb des Heimnetzes. Einzelheiten zum Portal: [MCP-Server](../portal/mcp-server.md).

## Welche Inhalte der Homepage aus welcher Quelle kommen

Claude gleicht diese Bereiche ab (Skill „TCO Homepage aktualisieren“):

| Bereich | Seite | Abfrage im Portal |
|---|---|---|
| Hallenpreise | Halle | `/halle/preise` |
| Mitgliedsbeiträge | Mitgliedschaft | `/antrag` |
| Mitgliederzahlen | Startseite, Über Uns, Mitgliedschaft | `/analyse/export`, Entwicklung aus `/dashboard/diagramm/MITGLIEDER` |
| Termine | Startseite | `/kalender`: Mannschaftsspiele immer, andere Termine nur mit „Auf der Vereinshomepage zeigen“ |
| Ergebnisse | Startseite, Spielbetrieb | `/sport/spielberichte/spieltage` |

Namen von Mitgliedern, Teilnehmerlisten und Einzelergebnisse gehen nie auf die Homepage. Texte, Fotos und Layout werden
in WordPress gepflegt, auf Auftrag auch von Claude über Weg 3. Werden die Bausteine (5) eingeschaltet, brauchen Termine und Ergebnisse keinen Abgleich über Claude mehr.

## Instagram: jetzt und später

| Phase | Beitrag entsteht in | Weg |
|---|---|---|
| Heute | Instagram | Weg 9: Claude übernimmt neue Beiträge auf Auftrag, mit Originaldatum und Schlagwort des Jahres. Sie erscheinen unter „Events“ und auf der Jahresseite |
| Möglicher Zwischenschritt | Instagram | Weg 8: n8n holt neue Beiträge, lädt die Bilder in die Mediathek und legt den Beitrag an, zuerst als Entwurf |
| Ziel | Portal, App „Veröffentlichen“ | Wege 6 und 7: nach Prüfung der Bildrechte und Freigabe durch eine zweite Person verteilt das Portal an Homepage, Facebook und Instagram |

- **Nie 6/7 zusammen mit 8 oder 9.** Sonst kommt ein Beitrag aus dem Portal über Instagram zurück und steht doppelt auf der
  Homepage. Beim Umstieg zuerst die Übernahme aus Instagram beenden, dann den ersten Beitrag im Portal veröffentlichen.
- **Weg 9 im Einzelnen:** Angekündigte Termine, die vorbei sind, und Bilder mit unklaren Rechten bleiben weg. Emojis, Hashtags
  und private Telefonnummern entfallen. Bei Videos kommen Vorschaubild und Link zum Beitrag auf Instagram.
- **Voraussetzung für 7 und 8:** Instagram-Konto als Business-Konto. Für Weg 7 muss es zusätzlich mit der Facebook-Seite verknüpft sein.
- **Bilder bei Weg 7:** Instagram lädt sie selbst über eine kurzlebige, nicht erratbare Adresse des Portals. Das Portal muss
  dafür aus dem Internet erreichbar sein.
- **Bildrechte bei 8 und 9:** Beide umgehen die Prüfung im Portal. Deshalb klären, ob die Einwilligungen auch die Homepage nennen.

## Was noch einzurichten ist

1. Weg 5: Bausteine unter *Veröffentlichen → Homepage-Bausteine* einschalten, Plugin „TCO Portal“ in WordPress einrichten.
2. Weg 8 oder gleich 6 und 7: entscheiden, ob sich der Zwischenschritt über n8n noch lohnt.

Einrichtung im Einzelnen: [Veröffentlichen](veroeffentlichen.md), [Homepage-Bausteine](homepage-bausteine.md).

## Pflege

Ändert sich ein Weg oder sein Stand, im selben Pull Request diese Tabelle und den Abschnitt „Detail“ in
`scripts/systemlandschaft.mjs` anpassen, dann `npm run doku:systemlandschaft`.
