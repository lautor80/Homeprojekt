# Ein Modul in ein eigenes Portal umziehen (29.12.2026)

Anlass: Euroflex zieht auf einen zweiten Server, dort läuft das Portal nur mit `PORTAL_MODULES=transport`. Das Zurücksichern des
Bereichs *Transport* allein reicht nicht: Nummernkreise, Anbindungen, API-Schlüssel, Rollen und Benutzer liegen im Schema `core`.
Die Basis mitzunehmen brächte dagegen alle Vereinsbenutzer, fremde Zugangsdaten und die Sicherungsjobs mit.

**Oberfläche:** Administration → System → Sicherung → *Euroflex aus Nextcloud übernehmen* (`web/src/pages/UebernahmeDialog.tsx`).
Nur sichtbar, wenn genau ein Fachmodul aktiv ist und es `umzug` anmeldet (`ServerModule.umzug`). Recht `core.backup:restore`.

**Quelle:** täglicher Nextcloud-Export im Format *Einzelne XML-Dateien* (Ordner `portal_…_automatisch`). Kopia-Stände und
`.portal`/ZIP-Dateien im Zielordner werden nicht gelesen. Jede Datei wird gegen `pruefsummen.sha256` geprüft.

**Ablauf** (`server/src/uebernahme.ts`, Auftrag mit Fortschritt):

1. Manifest lesen, Versionsstand von `core` und Modul vergleichen (neuere Sicherung wird abgelehnt).
2. Zeilen der Basis lesen und sofort filtern; Tabellen anderer Module werden nicht geladen.
3. Prüfen, ob sich die Zugangsdaten mit dem `PORTAL_SCHLUESSEL` dieses Portals entschlüsseln lassen, sonst Abbruch.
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
