# Ein Modul in ein eigenes Portal umziehen (29.12.2026, ergänzt 30.12.2026)

Anlass: Euroflex zieht auf einen zweiten Server, dort läuft das Portal nur mit `PORTAL_MODULES=transport`. Das Zurücksichern des
Bereichs *Transport* allein reicht nicht: Nummernkreise, Anbindungen, API-Schlüssel, Rollen und Benutzer liegen im Schema `core`.
Die Basis mitzunehmen brächte dagegen alle Vereinsbenutzer, fremde Zugangsdaten und die Sicherungsjobs mit.

**Stack des neuen Portals:** [`portainer-stack-euroflex.yml`](../../portainer-stack-euroflex.yml) – abgeleitet aus `portainer-stack.yml`,
fest auf `PORTAL_MODULES: transport`, eigene leere Datenbank, tägliches Datenbank-Backup, ohne die Variablen der KI-Erkennung des Vereins.
Einzutragen sind `POSTGRES_PASSWORD` und `PORTAL_URL`. Ändert sich `portainer-stack.yml`, diese Datei mitziehen.

**PORTAL_SCHLUESSEL** steht nicht in der Vorlage, weil er zum bisherigen Portal passen muss. Es gilt:

| Bisheriges Portal | Neues Portal |
|---|---|
| ohne Schlüssel (Zugangsdaten im Klartext) | kein Schlüssel nötig, die Übernahme läuft ohne |
| mit Schlüssel | derselbe Wert muss im Dienst `app` unter `environment` stehen (`PORTAL_SCHLUESSEL: …`), sonst bricht die Übernahme ab |

Ohne Schlüssel liegen die Zugangsdaten im Klartext in Datenbank und Sicherungen (Hinweis unter *System → Sicherheit*). Er lässt sich
nachträglich ergänzen; beim nächsten Start wird umgestellt (`allesVerschluesseln`).

**Oberfläche:** Administration → System → Sicherung → *Euroflex aus Nextcloud übernehmen* (`web/src/pages/UebernahmeDialog.tsx`).
Nur sichtbar, wenn genau ein Fachmodul aktiv ist und es `umzug` anmeldet (`ServerModule.umzug`). Recht `core.backup:restore`.

**Quelle:** täglicher Nextcloud-Export im Format *Einzelne XML-Dateien* (Ordner `portal_…_automatisch`). Kopia-Stände und
`.portal`/ZIP-Dateien im Zielordner werden nicht gelesen. Jede Datei wird gegen `pruefsummen.sha256` geprüft.

**Ablauf** (`server/src/uebernahme.ts`, Auftrag mit Fortschritt):

1. Manifest lesen, Versionsstand von `core` und Modul vergleichen (neuere Sicherung wird abgelehnt).
2. Zeilen der Basis lesen und sofort filtern; Tabellen anderer Module werden nicht geladen.
3. Sind Zugangsdaten verschlüsselt: prüfen, ob sie sich mit dem `PORTAL_SCHLUESSEL` dieses Portals entschlüsseln lassen, sonst Abbruch. Klartext wird übernommen.
4. Sicherheitskopie, dann in **einer** Transaktion Modul-Schema (`ruecksichern`) und Einträge der Basis (`zusatz`).

| Tabelle in `core` | Zeilen des Moduls |
|---|---|
| `number_ranges` | Präfixe aus `umzug.nummernkreise` |
| `verbindungen`, `varianten`, `jobs` | Id beginnt mit `<modul>.` |
| `funktionen` | `<modul>.…`, `m:`, `b:`, `a:` des Moduls |
| `paperless_mapping`, `api_keys`, `ki_zugang`, `ki_verbrauch`, `hinweise` | Spalte Modul |
| `roles`, `role_permissions` | Rollen mit mindestens einem Recht des Moduls (nicht `ADMIN`), nur mit diesen Rechten |
| `users`, `user_roles`, `zwei_faktor*` | Benutzer dieser Rollen; gibt es den Benutzernamen schon, bleibt das Konto und bekommt die Rolle dazu |
| `mail_protokoll`, `mail_antworten` | Anwendung aus `umzug.mailAnwendungen`, neue laufende Nummern |
| `change_header`, `change_item` | Belege der Modul-Tabellen, nur wenn der Export Änderungsbelege enthält |

Der Zugang zur Nextcloud kommt mit jeder Anfrage aus dem Dialog und wird nicht gespeichert. Ein erneuter Lauf ersetzt den vorigen.

**Nicht enthalten:** Anmeldung bei Outlook (Credential in n8n), Dokumente in Paperless, persönliche Startseite und Favoriten,
Name und Logo des Portals. Kommt eine Tabelle in `core` mit Zeilen je Modul dazu, gehört sie in die Liste in `uebernahme.ts`.

Test: `server/test/uebernahme.test.ts`.
