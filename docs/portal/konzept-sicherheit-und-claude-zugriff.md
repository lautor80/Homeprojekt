# Konzept: Claude-Zugriff (MCP) mit Protokoll, OAuth und Schreibrechten · Sicherheitspunkte aus der Prüfung vom 21.12.2026

Stand 21.12.2026 – Ergebnis des Gesprächs vom 21.12.2026. Reihenfolge der Umsetzung am Ende.

**Umgesetzt am 22.12.2026:** MCP-Protokoll (#929), sichere Cookies und Proxy-Vertrauen (#931), Zwei-Faktor-Pflicht je Rolle (#932),
Anmeldeprotokoll, Sitzungen, Inaktivität, verschlüsselte Zugangsdaten (#940), Claude-Zugriff über OAuth mit schreibenden Werkzeugen (#941).
Maßgeblich für den heutigen Stand sind die Fachdokus, z. B. [mcp-server.md](mcp-server.md); dieses Dokument hält die Entscheidungen fest.

## 1. Lese-Protokoll für den MCP-Server

Heute stehen Abrufe über den lesenden MCP-Server (#918) nur im Server-Log. Neu: Tabelle `core.mcp_protokoll` (Zeitpunkt, Benutzer bzw.
Zugriff, Werkzeug, Parameter ohne Geheimnisse, Anzahl Treffer, Dauer, Ergebnis ok/abgelehnt/Fehler). Anzeige unter
*Administration → Schnittstellen → Claude-Zugriff* mit Filter; Aufbewahrung einstellbar (Standard 12 Monate, Job räumt auf).

## 2. Anmeldung über OAuth statt Schlüssel in der Adresse

1. Das Portal wird in Claude als Connector **ohne** Schlüssel in der URL eingetragen.
2. Beim ersten Verbinden leitet Claude auf die Anmeldeseite des Portals – normale Anmeldung mit Passwort und ggf. Zwei-Faktor.
3. Das Portal zeigt die **Freigabeseite**: Claude möchte zugreifen; je Modul und je Funktion **Anzeigen / Anlegen / Ändern / Löschen**
   einzeln anhaken.
4. Das Portal gibt ein kurzlebiges Zugriffstoken (plus Erneuerungstoken) aus. Es kann nie mehr als der Benutzer selbst: es erbt
   seine Rollen, eingeschränkt auf die Freigabe.
5. *Administration → Schnittstellen → Claude-Zugriff*: Liste der erteilten Zugriffe mit Umfang, letzter Nutzung und **Entziehen**.

Technik: OAuth 2.1 mit PKCE, dynamische Client-Registrierung wie von MCP vorgesehen; Tokens nur als Hash in der Datenbank.
Der bisherige Schlüssel-Zugang bleibt bis zur Umstellung bestehen und wird danach abgeschaltet.

## 3. Schreibende Werkzeuge

- Je Funktion getrennte Werkzeuge für **Anzeigen, Anlegen, Ändern, Löschen** – Torsten entscheidet je Funktion, was Claude darf
  (Freigabe aus Abschnitt 2).
- Jede Änderung landet in den Änderungsbelegen mit **„über Claude im Auftrag von <Benutzer>“**.
- **Zahlungen: Vier-Augen-Prinzip für Claude immer Pflicht** (siehe TCO-Konzept Zahlungslauf) – Claude bereitet höchstens vor,
  ein Mensch gibt frei. Für menschliche Benutzer ist das Vier-Augen-Prinzip dagegen einschaltbar.
- Versand (Mail, Rundschreiben) und Löschen nur, wenn ausdrücklich freigegeben; Standard aus.

## 4. Vermietung: Paperless-Dokumente je Haus absichern

**Lücke:** Ein Benutzer, der auf ein Haus beschränkt ist, kann über die Dokumentnummer Paperless-Dokumente anderer Häuser öffnen.

- **Prüfung im Server** bei jedem Dokumentabruf (Vorschau, Download, Vorschaubild): Gehört das Dokument zu einem Haus, das der
  Benutzer sehen darf? Grundlage: Verknüpfung im Portal (laufende Kosten, Abrechnungen, Zähler, Verträge); sonst der Haus-Tag in
  Paperless. Kein Haus ermittelbar → **gesperrt**. Abgelehnte Zugriffe ins Protokoll.
- **Haus-Tag in Paperless** zusätzlich („doppelt hält besser“): je Haus ein Tag (z. B. `Haus <Kurzname>`), wird bei jeder Ablage
  aus dem Portal gesetzt.
- **Tags anlegen und nachziehen** (Stand 21.12.2026: die Haus-Tags gibt es in Paperless noch nicht): einmaliger Lauf *Vermietung → Haus und Mieter → Haus-Tags in Paperless abgleichen*: legt fehlende
  Tags an und setzt sie an allen Dokumenten, die das Portal einem Haus zuordnen kann; Liste der Dokumente ohne Zuordnung zur Nacharbeit. Der Lauf ist wiederholbar (setzt nur fehlende Tags) und zeigt vorher, wie viele Dokumente je Haus betroffen sind.

## 5. Sichere Cookies und Proxy hinter Pangolin – mit Ausnahme fürs Heimnetz

**Lücke:** In `portainer-stack.yml` / `portainer-stack-komplett.yml` sind `SECURE_COOKIES` und `TRUST_PROXY` standardmäßig aus.
Hinter Pangolin ist das Sitzungs-Cookie dann nicht auf HTTPS beschränkt, und die Sperren je Adresse (Fehlversuche, Registrierung,
„Passwort vergessen“) treffen alle gemeinsam, weil alle Anfragen von Pangolin kommen.

Entscheidung: **an, aber mit Ausnahme fürs Heimnetz** (weniger streng, dafür im Heimnetz weiter direkt über
`http://<server>:<port>` erreichbar).

- Neue Einstellung `HEIMNETZ` (z. B. `192.168.178.0/24`): Anfragen **direkt** aus diesem Netz (ohne Proxy-Header) bekommen ein
  Cookie ohne `Secure` und funktionieren über http. Alle anderen nur über https.
- `TRUST_PROXY=1` in den Stack-Dateien als Vorgabe; die echte Client-Adresse kommt aus `X-Forwarded-For` von Pangolin.
- Folge für die laufende Instanz: einmal neu anmelden. Nach außen darf nur Pangolin offen sein, sonst ließe sich die Adresse fälschen.
- **Doku in voller Tiefe:** `docs/portal/sicherheit-nach-aussen.md` (was die Schalter tun, welche Fälle es gibt, wie man prüft, dass
  es wirkt), README Abschnitt Portainer, Notfallhandbuch.

## 6. Zwei-Faktor je Rolle (optional) und Benutzerwechsel nachvollziehbar

- **Zwei-Faktor-Pflicht als Einstellung je Rolle**, Standard aus – alles bleibt freiwillig, bis die Pflicht für eine Rolle
  eingeschaltet wird. Mit Pflicht: Anmeldung ohne eingerichteten zweiten Faktor führt direkt in die Einrichtung.
- **Weltenwandler (Benutzer wechseln):** Änderungsbelege tragen künftig den echten Benutzer **und** den Benutzer, in dessen Namen
  gearbeitet wird („Admin im Auftrag von …“). Der Wechsel selbst wird protokolliert.

## 7. Datenschutz

Einwilligungen (Fotos, Veröffentlichung) stammen aus dem Aufnahmeantrag; Mitglieder können sie im Mitgliederstamm selbst ändern.
Prüfen: Wirkt ein Widerruf sofort auf Homepage, Veröffentlichen und Bildauswahl (Immich)?

## 8. Geparkt (als Issues)

- Diebstahlschutz des Servers (Plattenverschlüsselung, Tang/Clevis)
- Zugangsdaten in der Datenbank verschlüsseln (AES-GCM, Schlüssel als Docker-Secret, nur setzen statt anzeigen)
- Nächtliche Sicherung der Paperless-Dokumente in die Nextcloud (Exporter, rclone, Meldung ans Portal, Wiederherstellungstest)

## 9. Reihenfolge der Umsetzung (Vorschlag)

1. Vermietung: Dokumentzugriff je Haus (Sicherheitslücke)
2. Sichere Cookies / Proxy mit Heimnetz-Ausnahme
3. Lese-Protokoll MCP
4. Benutzerwechsel in Änderungsbelegen, Zwei-Faktor je Rolle
5. TCO: Zahlungslauf mit Freigabe → Pauschalen → E-Rechnungen
6. OAuth und schreibende MCP-Werkzeuge
