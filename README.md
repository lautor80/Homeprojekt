# Portalbasis

Self-hosted Web-Portal im SAP-Fiori-Look – ohne SAP-Basis.
Die Basis enthält alles, was jede Anwendung braucht; die Fachlichkeit kommt als **Modul** dazu
(z. B. `tco` für den Verein, `transport` für ein Transportwesen). Beide Projekte nutzen dieselbe Basis,
jede Installation schaltet nur ihre Module ein.

**Versionen:** eine Version je Kalenderwoche seit dem Start (0.1 = Woche bis 08.11.2026, 0.2 = KW 46 …); die Kopfzeile zeigt
„v0.6 · Stand TT.MM. HH:MM“. Im **Benutzermenü** steht immer „Version 0.6 · Stand …“ (auch ohne Bauangaben, dann aus
`web/src/version-stand.json`); ein Klick öffnet den Dialog **Versionen** (`web/src/shell/VersionenDialog.tsx`): je Version Zeitraum,
**neue Apps** (Link öffnet die App; erkannt an neuen Menüeinträgen in `web/src/shell/core.tsx` und `modules/*/web/index.ts`) und alle
Änderungen nach Modul mit Link auf den PR, Fehlerbehebungen markiert; Suche (Titel, App, Modul, #PR) und „Ohne Fehlerbehebungen“; die aktive
Version ist aufgeklappt. Daten aus `web/src/versionen.json` (erst beim Öffnen geladen), erzeugt zusammen mit der Markdown-Fassung; der
CI-Bau des Images erzeugt sie vorher neu, damit das Image seine eigene Version kennt. Was in welcher Version dazukam, steht nach Modul und Art in [docs/versionen.md](docs/versionen.md) –
wird nach jedem Push auf `main` automatisch aus der Git-Historie nachgeführt (Workflow `.github/workflows/versionen.yml`), von Hand mit
`npm run doku:versionen` (braucht die volle Historie, Logik in `scripts/versionen.mjs`). In Branches nicht von Hand ändern.

## Dokumentation

Die Beschreibung der Funktionen steht nicht mehr in dieser Datei, sondern **je Thema in einer eigenen Datei** unter `docs/` –
kurz genug zum Lesen, und zwei Änderungen an verschiedenen Apps geraten sich nicht mehr in die Quere.

| Ordner | Inhalt |
|---|---|
| [docs/portal/](docs/portal/) | Portalbasis und Administration: Anmeldung, Berechtigungen, Sicherung, Jobs, Sicherheit … (31 Dateien) |
| [docs/tco/](docs/tco/README.md) | Modul `tco` – TC Oberthal, Vereinsportal (89 Dateien, Einstieg: [README](docs/tco/README.md)) |
| [docs/transport/](docs/transport/README.md) | Modul `transport` – Euroflex-Auftragsverwaltung (45 Dateien, Einstieg: [README](docs/transport/README.md)) |
| [docs/miete/](docs/miete/README.md) | Modul `miete` – Vermietung (siehe auch [docs/vermietung.md](docs/vermietung.md)) |
| [docs/wca/](docs/wca/README.md) | Modul `wca` – WCA Zeitenkontrolle (siehe auch [docs/wca.md](docs/wca.md)) |
| [docs/landschaft/](docs/landschaft/README.md) | System- und Prozesslandschaft, aus dem Code erzeugt |
| [docs/versionen.md](docs/versionen.md) | was in welcher Version dazukam |

**Neue oder geänderte Funktion dokumentieren:** die passende Datei im Ordner des Moduls ändern oder eine neue anlegen
(`docs/<modul>/<app>-<thema>.md`, Überschrift = Name der Funktion). Diese Datei hier nur ändern, wenn sich Installation, Betrieb oder
Entwicklung ändern.

Verwaltung und Grundlagen im Einzelnen:

- [Oberflächen-Leitfaden (Fiori Horizon)](docs/portal/oberflaechen-leitfaden-fiori-horizon.md)
- [Sensible Daten (Feldberechtigungen)](docs/portal/sensible-daten-feldberechtigungen.md)
- [Weltenwandler: Benutzer wechseln ohne neue Anmeldung (Berechtigungstests)](docs/portal/weltenwandler-benutzer-wechseln-ohne-neue-anmeldung.md)
- [Benutzerverwaltung: Rollenmatrix, Prüfung und Verprobung (Administration)](docs/portal/benutzerverwaltung-rollenmatrix-pruefung-und-verprobung.md)
- [Tabellenansicht (Administration)](docs/portal/tabellenansicht-administration.md)
- [Jobs (Administration)](docs/portal/jobs-administration.md)
- [Hilfe und Neuigkeiten (Erklärvideos und „Was ist neu“)](docs/portal/hilfe-und-neuigkeiten.md)
- [Claude-Verbrauch je API-Schlüssel (Einstellungen)](docs/portal/claude-verbrauch-je-api-schluessel-einstellungen.md)
- [E-Mail-Versand (n8n)](docs/portal/e-mail-versand-n8n.md)
- [API-Schlüssel für Fremdsysteme](docs/portal/api-schluessel-fuer-fremdsysteme.md)
- [Sicherheit](docs/portal/sicherheit.md)

## Installation

Voraussetzung: Linux-Server (z. B. Debian 12 als Proxmox-LXC oder -VM) mit Internetzugang.

```bash
git clone <repo-url> portal && cd portal
./install.sh            # fragt Port, Module, Domain, Ablageorte, Paperless und n8n
# oder ohne Rückfragen:
./install.sh --yes
# Paperless-ngx und/oder n8n im selben Stack (auch nachträglich bei bestehender Installation):
./install.sh --paperless --n8n
```

Das Skript installiert bei Bedarf Docker, erzeugt die `.env` mit zufälligem Datenbank-Passwort,
baut und startet alle Container und gibt die Adresse aus. Beim ersten Aufruf im Browser startet der
**Einrichtungsassistent** (Organisation und erster Administrator).

| Container | Aufgabe |
|---|---|
| `app` | Portal (API + Oberfläche), spielt beim Start die Datenbank-Migrationen ein |
| `db` | PostgreSQL 16, Daten in `./data/postgres` |
| `gotenberg` | PDF-Erzeugung |
| `backup` | täglicher `pg_dump` nach `./data/backups`, Rotation nach `BACKUP_KEEP_DAYS` |
| `caddy` | optional (`PORTAL_DOMAIN` gesetzt): HTTPS mit automatischem Zertifikat |
| `paperless`, `paperless-db`, `paperless-redis`, `paperless-tika` | optional (Profil `paperless`): Paperless-ngx mit eigener Datenbank, Port `PAPERLESS_PORT` (8000); die Paperless-Datenbank sichert der `backup`-Container mit (`paperless_<datum>.dump`), die Dokumente (`media/documents`) als Tagesstand unter `paperless_dokumente/<datum>` |
| `n8n` | optional (Profil `n8n`): n8n für Mailversand und Importe, Port `N8N_PORT` (5678); Workflows in [`docs/n8n`](docs/n8n) |

**Ablageorte** stehen in der `.env` und werden beim Installieren abgefragt, bei `./update.sh` in ältere
`.env`-Dateien ergänzt und als Ordner (Besitzer UID 1000) angelegt:

| Einstellung | Inhalt | Standard |
|---|---|---|
| `SICHERUNG_PFAD` | Portal-Sicherungen (Administration → System → Sicherung) | `./data/sicherungen` |
| `BACKUP_PFAD` | nächtliche Datenbank-Backups (Archiv, Rotation nach `BACKUP_KEEP_DAYS`) | `./data/backups` |
| `PAPERLESS_PFAD` | Paperless: Datenbank, Dokumente (`media`), Export, Eingang (`consume`) | `./data/paperless` |
| `PAPERLESS_ABLAGE_PFAD` | optional: Paperless-Dokumente (`media`, `export`, `consume`) getrennt von Datenbank und Index, z. B. auf einem Windows-Laufwerk | leer = unter `PAPERLESS_PFAD` |
| `PAPERLESS_CONSUMER_POLLING` | Eingangsordner alle N Sekunden abfragen (Windows-Laufwerk, Netzfreigabe); `0` = Dateisystem-Ereignisse | `0` |
| `N8N_PFAD` | n8n: Workflows, Zugangsdaten | `./data/n8n` |

Absolute Pfade (z. B. ein eingebundenes NAS unter `/mnt/nas/portal/…`) sind möglich. **Windows:** Betrieb mit Docker Desktop (WSL 2), Windows-Ordner als Ablageorte und lokale Paperless-Anbindung beschreibt [`docs/windows-docker.md`](docs/windows-docker.md). Die optionalen Dienste
stehen in `COMPOSE_PROFILES` (z. B. `paperless,n8n`); Passwörter und Schlüssel erzeugt `install.sh` zufällig,
die Paperless-Anmeldung zeigt es am Ende an. Im Portal dann die internen Adressen eintragen:
Paperless `http://paperless:8000` mit API-Token und den Mail-Webhook `http://n8n:5678/webhook/tco-mailversand` mit Webhook-Schlüssel
unter **Administration → Schnittstellen → Anbindungen** (gilt für alle Module). Ist Paperless auch aus dem Internet erreichbar (Reverse Proxy), dort zusätzlich die
*Adresse für Freigabelinks* eintragen – ohne externe Adresse versendet das Portal keine Freigabelinks.

Hinter einem vorhandenen Reverse Proxy (z. B. Nginx Proxy Manager, Pangolin/Traefik): Domain leer lassen,
Proxy auf `http://<server>:<PORTAL_PORT>` zeigen lassen und in der `.env` (bzw. in Portainer unter „Environment variables“)
`SECURE_COOKIES=true` und `TRUST_PROXY=true` setzen. `TRUST_PROXY=true` vertraut **genau einer Station**: Es zählt die
Client-IP, die der Proxy selbst an `X-Forwarded-For` anhängt – was der Besucher mitschickt, bleibt wirkungslos. Stehen
mehrere Proxys hintereinander (z. B. CDN + Proxy), die Anzahl eintragen (`TRUST_PROXY=2`).
Ohne Proxy bleibt `TRUST_PROXY=false` – sonst ließen sich die Sperren mit gefälschten Headern umgehen. Steht ein Proxy
davor und `TRUST_PROXY` fehlt, haben alle Besucher dieselbe Adresse: Die Sperren je Adresse (Registrierung, „Passwort
vergessen“) gelten dann für alle gemeinsam; das Server-Log weist bei der ersten Anmeldung darauf hin.
Mit `SECURE_COOKIES=true` lässt sich das Portal nur noch über `https://` anmelden (nicht mehr direkt über `http://<server>:<Port>`).

Nach der Einrichtung: **TC Oberthal → Stammdaten** ausfüllen (Vereinsname, Anschrift, IBAN, Steuernummer) und
**Administration → Schnittstellen → Anbindungen** (Paperless, E-Mail-Versand, n8n-Webhooks für EP3, Rückmeldungen und Ferien). Das Repository enthält keine Vereinsdaten; alles kommt aus den Stammdaten bzw. dem SAP-Import.

### Installation über Portainer

1. In Portainer **Stacks → Add stack**, Name z. B. `portal`, **Web editor**.
2. Inhalt von [`portainer-stack.yml`](portainer-stack.yml) einfügen.
3. Unter **Environment variables** `POSTGRES_PASSWORD` mit einem langen Zufallswert setzen
   (optional `PORTAL_PORT`, Standard 8080).
4. **Deploy the stack** – danach `http://<server>:8080` öffnen und den ersten Administrator anlegen.

Ablageorte: Standard sind die Volumes `portal_sicherungen` und `portal_backups`. Mit den Variablen `SICHERUNG_PFAD`
und `BACKUP_PFAD` (absoluter Host-Pfad, Besitzer UID 1000) landen Sicherungen und Backups stattdessen in einem
Ordner auf dem Server. **Mit Paperless-ngx und n8n:** [`portainer-stack-komplett.yml`](portainer-stack-komplett.yml)
verwenden und zusätzlich `PAPERLESS_SECRET_KEY`, `PAPERLESS_DB_PASSWORD`, `PAPERLESS_ADMIN_PASSWORD` und
`N8N_ENCRYPTION_KEY` setzen.

Alle Fachmodule sind aktiv (`PORTAL_MODULES=*`). Was jemand im Menü sieht, steuern die Rollen
(Administration → Benutzer und Rechte → Rollen): Ein Menüpunkt erscheint nur mit der passenden Berechtigung, eine leere Gruppe
verschwindet ganz. **Update:** Stack öffnen → *Update the stack* mit *Re-pull image* – die Datenbank wird beim
Start automatisch migriert. Daten und Backups liegen in den Volumes `portal_db`, `portal_backups` (nächtlicher pg_dump) und `portal_sicherungen` (Portal-Sicherungen).

### Betrieb

```bash
./update.sh                                   # Backup, git pull, neu bauen, Migrationen
./restore.sh data/backups/portal_<datum>.dump # Backup zurückspielen (ganze Datenbank, Shell)
# Im Portal: Administration → System → Sicherung – Sicherung je Bereich (Basis, TC Oberthal, Euroflex),
# optional verschlüsselt, Download/Upload, Prüfung und Rücksicherung mit automatischer Sicherheitskopie.
# Format wahlweise .portal (kompakt, optional verschlüsselt) oder ZIP mit XML-Dateien (lesbar, bearbeitbar, importierbar).
# Täglicher Export in die Nextcloud (WebDAV): als eine Datei (.portal/ZIP) oder dateiweise ohne ZIP – je Lauf ein Ordner
# mit einzelnen XML-Dateien, manifest.xml zuletzt, pruefsummen.sha256; nach jeder Übertragung Prüfung der Vollständigkeit.
# Scheitert der Tageslauf (z. B. Nextcloud kurz nicht erreichbar), neuer Versuch am selben Tag 30 Min., 1½ und 3 Std. nach der Uhrzeit;
# Netzfehler nennen die Ursache (ECONNREFUSED, ENOTFOUND, Zeitüberschreitung …) statt nur „fetch failed“.
# Vollständigkeit: der Export enthält jede Tabelle jedes aktiven Bereichs (Basis, TC Oberthal, Transport/Euroflex …; nie: Sitzungen,
# Sperren; Änderungsbelege nach Einstellung) – vor dem Upload gegen die Datenbank geprüft, sonst Fehler; die Meldung nennt je Bereich
# die Zahl der Tabellen. Wird der Server während eines Exports neu gestartet (z. B. automatisches Update), bleibt der Status nicht mehr
# auf „läuft …“ stehen: der Lauf gilt als abgebrochen (Fehler im Arbeitsvorrat) und wird – ist die letzte erfolgreiche Sicherung
# älter als ein Tag – sofort wiederholt (abgebrochen/sofortNachAbbruch in server/src/backup-export.ts).
docker compose exec backup sh /backup.sh now  # Backup sofort
docker compose logs -f app                    # Log ansehen
```

#### Paperless-Dokumente sichern und zurückspielen

Der `backup`-Container sichert nachts neben der Paperless-Datenbank auch die Dokumente selbst (Ordner `media/documents`:
Originale, Archiv-PDFs, Vorschaubilder). Jeder Lauf legt im Sicherungsordner einen vollständigen Tagesstand
`paperless_dokumente/<JJJJ-MM-TT_hhmmss>` an; unveränderte Dateien sind Hardlinks auf den Vortag und belegen nur einmal
Platz. Aufbewahrung wie bei den Datenbank-Sicherungen (`BACKUP_KEEP_DAYS`), der jüngste Stand bleibt immer. Kann das
Sicherungsziel keine Hardlinks (manche Netzlaufwerke), wird ein einziger Stand fortgeschrieben (Hinweis im Protokoll).
Die Stände stehen unter *Administration → System → Sicherung*; bleibt die Sicherung aus oder wird nur die Datenbank
gesichert (z. B. Portainer-Stack nach dem Update nicht neu bereitgestellt), meldet es der Arbeitsvorrat.

Zurückspielen (Datenbank und Dokumente vom selben Lauf verwenden):

```bash
docker compose stop paperless
# 1. Dokumente: Stand in den Paperless-Ordner media/documents kopieren (vorher den alten Inhalt beiseitelegen)
cp -a data/backups/paperless_dokumente/<datum>/. data/paperless/media/documents/
# 2. Datenbank: paperless_<datum>.dump einspielen
docker compose exec -T paperless-db pg_restore --clean --if-exists -U paperless -d paperless < data/backups/paperless_<datum>.dump
docker compose start paperless
docker compose exec paperless document_index reindex   # Suchindex neu aufbauen
```

## Entwicklung

```bash
npm install
# Postgres lokal bereitstellen, dann:
DATABASE_URL=postgres://portal:portal@localhost:5432/portal npm run dev:server   # API auf :8080
npm run dev:web                                                                  # Oberfläche auf :5173
TEST_DATABASE_URL=postgres://portal:portal@localhost:5432/portal_test npm test   # Integrationstest
npm run typecheck
```

**Browser-Tests (seit 07.12.2026):** Neben den Servertests (`npm test`) öffnet die CI jede feste Seite des Portals im Browser
(Job **browser** in `.github/workflows/ci.yml`, Playwright/Chromium, Paket `e2e/` mit eigener `package.json` – das Lockfile des Portals
bleibt unberührt). Der Test meldet sich über die Oberfläche an, prüft die gepackte Auslieferung und öffnet alle festen Seiten
(aus `web/src/shell/core.tsx` und `modules/*/web/index.ts` gelesen, neue Apps sind ohne Zutun dabei) mit leerer Datenbank. Er fällt
durch bei einem nicht abgefangenen Fehler im Browser, bei weißer Seite und bei Serverfehlern (5xx) der Schnittstellen. Fachliche
Abläufe prüft er nicht. Bei Fehlschlag hängt der Bericht `browser-bericht` am Lauf. Lokal: siehe [e2e/README.md](e2e/README.md).

### Aufbau

```
server/src/          Kern: Anmeldung, Rollen, Änderungsbelege, Einstellungen, PDF, Migrationen
server/migrations/   SQL-Migrationen des Kerns (Schema core)
web/src/             Kern der Oberfläche: Shell, Login, Administration, wiederverwendbare Bausteine
modules/<id>/server  Modul: Routen, Berechtigungen, eigene Migrationen (eigenes DB-Schema)
modules/<id>/web     Modul: Navigation, Seiten, Kacheln
```

## Neues Modul anlegen (z. B. `transport`)

Vorlage ist `modules/beispiel` (Kontakte mit Liste, Objektseite, Löschen mit Begründung, PDF, Historie).

1. Ordner kopieren: `cp -r modules/beispiel modules/transport` und Inhalte umbenennen.
2. **Datenbank** – `modules/transport/server/migrations/001_*.sql`:
   ```sql
   create schema transport;
   create table transport.auftraege ( ... );
   select core.enable_audit('transport.auftraege', 'AUFTRAG', 'auftragsnr', '', 'id,created_at,updated_at');
   ```
3. **Server** – `modules/transport/server/index.ts`: `id: 'transport'`, Berechtigungen
   (`transport.auftraege:display|edit|storno`), `auditObjects`, Routen.
   Schreibende Zugriffe immer über `change(req, tx => ...)` – dann kennt der Änderungsbeleg Benutzer,
   Aktion und Begründung. Prüfung im Backend mit `requireAuth('<berechtigung>')` bzw. `can(req, ...)`.
4. **Oberfläche** – `modules/transport/web/index.ts`: Navigation, Routen, Kacheln.
   Bausteine: `AppPage`, `FormGrid`/`TextField`, `ChangeHistoryButton`, `ConfirmDialog` (mit Begründung), `api`, `toast`.
5. Registrieren in `server/src/modules.ts` und `web/src/modules.ts`.
6. Aktivieren in der `.env`: `PORTAL_MODULES=transport` und `./update.sh`.
