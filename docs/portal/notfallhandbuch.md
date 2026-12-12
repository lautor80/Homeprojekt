# Notfallhandbuch und Hauptadministrator

**Entscheidung Torsten 12.12.2026:** Der Administrator darf nie ersetzt werden. Das Portal kennt deshalb genau einen **Hauptadministrator** – den Benutzer, der das Portal eingerichtet hat (bei bestehenden Installationen: der älteste aktive Benutzer mit der Rolle Administrator).

## Was für den Hauptadministrator gilt

| | Hauptadministrator | weitere Administratoren |
|---|---|---|
| löschen, sperren | nie – auch nicht durch sich selbst | wie jeder Benutzer (nicht sich selbst, nicht den letzten aktiven Administrator) |
| Rolle Administrator entziehen | nie | ja, nur durch einen Administrator |
| Name, E-Mail, Rollen, Kennwort, Einmal-Link, Zwei-Faktor zurücksetzen | nur er selbst | durch Benutzerpfleger (`core.users:edit`) |
| Weltenwandler (Benutzer wechseln) | niemand wechselt zu ihm | wie bisher |

- In der Benutzerverwaltung steht beim Status **„Hauptadmin“**; im Dialog erklärt ein Hinweis die Regeln, für andere ist der Dialog schreibgeschützt.
- Die Sperre sitzt in der **Datenbank** (Trigger auf `core.users` und `core.user_roles`, Migration `031_hauptadmin.sql`): Sie greift auch für Jobs und Fachmodule (z. B. Austritt eines Mitglieds), nicht nur in der Oberfläche. Es kann nur einen Hauptadministrator geben (eindeutiger Index).
- Wird eine Sicherung von vor dieser Änderung zurückgesichert, kennzeichnet das Portal wieder den ältesten aktiven Administrator (`core.hauptadmin_sicherstellen()`).
- Zusätzlich gilt jetzt allgemein: Die **Rolle Administrator vergeben oder entziehen nur Administratoren.** Ein Benutzerpfleger ohne diese Rolle kann sich also nicht selbst zum Administrator machen.

## Empfehlung: ein zweiter Administrator als Vertretung

Ein zweiter Administrator ersetzt den Hauptadministrator nicht, hält aber das Portal am Laufen, wenn der Hauptadministrator nicht erreichbar ist (Urlaub, Krankheit): Benutzer freischalten, Kennwörter von Mitgliedern zurücksetzen, Jobs neu starten. Den Zugang des Hauptadministrators kann er nicht übernehmen.

## Notfälle

**1. Hauptadministrator hat sein Kennwort vergessen**
- Normalfall: auf der Anmeldeseite „Kennwort vergessen“ – der Link geht an die E-Mail-Adresse des Hauptadministrators (deshalb dort eine E-Mail-Adresse hinterlegen).
- Ohne E-Mail (Mailversand gestört): auf dem Server ein neues Kennwort setzen. Im Ordner der Installation:
  ```sh
  # 1. Hash für ein neues Kennwort erzeugen (mind. 10 Zeichen)
  docker compose exec app node -e "import('@node-rs/argon2').then(async (a) => console.log(await a.hash(process.argv[1], { memoryCost: 19456, timeCost: 2, parallelism: 1 })))" 'Neues-Kennwort-123'
  # 2. Hash eintragen – Kennwortwechsel bei der nächsten Anmeldung ist Pflicht
  docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
  update core.users set password_hash = '<Hash aus Schritt 1>', must_change_password = true where hauptadmin;
  ```
  (Bei Portainer dieselben Befehle in der Konsole der Container `app` bzw. `db`.)

**2. Handy mit der Authenticator-App und Notfallcodes verloren**
Ein anderer Administrator kann den zweiten Faktor des Hauptadministrators bewusst nicht zurücksetzen. Auf dem Server:
```sql
delete from core.zwei_faktor_codes where user_id = (select id from core.users where hauptadmin);
delete from core.zwei_faktor where user_id = (select id from core.users where hauptadmin);
```
Danach mit dem Kennwort anmelden und die Zwei-Faktor-Anmeldung neu einrichten.

**3. Portal startet nicht oder Daten sind beschädigt**
- Sicherungen: tägliches Datenbank-Backup (`data/backups`, siehe [Betrieb](betrieb.md)) und die Portal-Sicherung (Administration → System → Sicherung, täglicher Export in die Nextcloud, siehe [Sicherung](sicherung-ueberwachung-und-gepruefte-datenbank-sicherung.md)).
- Zurücksichern: `./restore.sh data/backups/<datei>.dump` (ersetzt die ganze Datenbank) oder in der Oberfläche je Bereich.

**4. Der Hauptadministrator scheidet dauerhaft aus**
Bewusst nicht in der Oberfläche vorgesehen. Wer Zugriff auf den Server hat, kann es nach Vorstandsbeschluss in der Datenbank ändern (Trigger kurz umgehen, alten Hauptadministrator abgeben, neuen setzen):
```sql
begin;
set local session_replication_role = replica;
update core.users set hauptadmin = false where hauptadmin;
update core.users set hauptadmin = true where lower(username) = lower('<neuer Benutzername>');
commit;
```
Der neue Hauptadministrator muss die Rolle Administrator haben und aktiv sein.

## Was im Verein schriftlich hinterlegt sein sollte (außerhalb des Portals)

- Wer Zugang zum Server hat (Hoster, Zugangsdaten im Passwort-Tresor des Vorstands, nicht im Portal).
- Wo die Sicherungen liegen (Nextcloud-Ordner, Server-Ordner) und wer sie lesen kann; Kennwort verschlüsselter Sicherungen.
- Domain, E-Mail-Versand (n8n bzw. SMTP), Paperless – je Dienst: Anbieter, Zugang, Ansprechpartner.
- Dieses Dokument ausgedruckt beim Präsidenten und beim zweiten Administrator.

Test: `server/test/hauptadmin.test.ts`.
