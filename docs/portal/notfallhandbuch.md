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

**5. Totalausfall des Servers („Systemtod“)**
Gemeint ist: Der Server ist weg oder nicht mehr zu retten (Hardware defekt, Hoster insolvent, Brand, Diebstahl, Verschlüsselung durch Schadsoftware). Die Container, Volumes und die `.env` bzw. die Variablen in Portainer sind verloren. Ziel ist ein neuer Server mit dem Datenstand der letzten Sicherung. Rechne mit einem halben bis ganzen Tag.

*Was heute (Stand 20.12.2026) wo gesichert ist*

| Daten | Sicherung | außer Haus? |
|---|---|---|
| Programm (Portal-Image, Stack-Dateien, n8n-Abläufe als JSON unter `docs/n8n/`) | GitHub und GitHub Container Registry | ja |
| Portal-Datenbank | tägliche [Sicherung in die Nextcloud](sicherung-kopia.md) (Administration → System → Sicherung, verschlüsselt, nur Änderungen; 14 Tages-, 8 Wochen-, 12 Monatsstände) – sobald sie eingerichtet und eingeschaltet ist | ja, wenn die Nextcloud nicht auf demselben Server läuft |
| Portal-Datenbank | bisheriger täglicher Export in die Nextcloud (Ordner `portal_<datum>_automatisch`, 5 Tage), solange der Job eingeplant ist | wie oben |
| Portal-Datenbank | nächtlicher `pg_dump` im Volume `portal_backups` | nein – liegt auf demselben Server; die Liste „Nächtliche Datenbank-Sicherungen“ war am 20.12.2026 leer (prüfen, ob der Baustein `backup` läuft) |
| Paperless-Datenbank | nächtlicher `pg_dump` im Volume `portal_backups` | nein |
| Paperless-Dokumente (Volume `paperless_media`) | keine | **nein – Lücke** |
| n8n-Zugangsdaten (Volume `n8n_daten`) | keine | nein – Abläufe aus `docs/n8n/` neu importieren, Zugangsdaten neu eintragen |
| Variablen des Stacks (`POSTGRES_PASSWORD`, `PAPERLESS_SECRET_KEY`, `N8N_ENCRYPTION_KEY` …) | nur in Portainer bzw. `.env` | **nur wenn im Passwort-Tresor hinterlegt** |

Die Zugänge, die im Portal gepflegt werden (Anbindungen unter Administration → Schnittstellen: Nextcloud, Paperless, Mailversand, SumUp …), stehen in der Portal-Datenbank und kommen mit der Rücksicherung zurück.

*Wiederanlauf Schritt für Schritt*
1. **Ruhe bewahren, nichts überschreiben.** Vorstand informieren (Vereinshandbuch → Notfallplan → „Ausfall Portal, Server oder Administrator“). Ist der Server gestohlen oder von Schadsoftware befallen, ist das zugleich eine **Datenpanne**: Meldung binnen 72 Stunden (Vereinshandbuch → „Datenpanne (DSGVO)“).
2. **Neuen Server bereitstellen:** Linux-VM oder -LXC mit Docker und Portainer (oder Docker Compose mit `install.sh`, siehe [Betrieb](betrieb.md)).
3. **Stack anlegen:** In Portainer einen Stack aus `portainer-stack-komplett.yml` (GitHub, Branch `main`) anlegen und die Variablen aus dem Passwort-Tresor eintragen. Fehlt ein Wert, einen neuen Zufallswert setzen – Folge bei `N8N_ENCRYPTION_KEY`: gespeicherte n8n-Zugangsdaten sind unbrauchbar und werden neu eingetragen.
4. **Portal starten:** Es kommt leer hoch, legt die Tabellen an und zeigt den Einrichtungsassistenten. Dort einen vorläufigen Administrator anlegen (wird durch die Rücksicherung ersetzt).
5. **Nextcloud verbinden:** Administration → Schnittstellen → Nextcloud: Adresse, Benutzer, App-Passwort (aus dem Tresor; ein neues App-Passwort in der Nextcloud anlegen, falls das alte auf dem alten Server bekannt war).
6. **Sicherung verbinden:** Administration → System → Sicherung → „Einrichten“: denselben Zielordner und das **Sicherungs-Passwort** vom Notfallblatt eintragen, speichern, „Verbindung testen“. Die vorhandenen Stände erscheinen in der Liste.
7. **Zurücksichern:** Am jüngsten Stand „Zurücksichern“, `WIEDERHERSTELLEN` eintippen. Das Portal ersetzt die ganze Datenbank und startet neu. Danach gelten wieder die alten Benutzer und Kennwörter.
   *Ohne eingerichtete Kopia-Sicherung (alter Export):* In der Nextcloud den jüngsten Ordner `portal_<datum>_automatisch` als ZIP herunterladen (nur mit `manifest.xml` vollständig) und unter Sicherung → „Sicherung hochladen“ zurücksichern. Eine Rücksicherung dieser Größe (über 800 MB) ist nicht getestet.
   *Ohne Portal:* Mit dem Programm Kopia (kopia.io) per WebDAV auf den Ordner verbinden, `portal.dump` des jüngsten Stands speichern und mit `pg_restore` bzw. `restore.sh` einspielen.
8. **Prüfen:** Anmelden mit dem eigenen Benutzer; Stichproben (Mitglieder, offene Rechnungen, Buchungen der letzten Tage); Administration → System → Jobs: alle eingeplant, Nextcloud-Export auf „jede Minute“; Testmail; Anbindungen testen.
9. **Erreichbarkeit:** Domain bzw. Reverse Proxy (z. B. Pangolin) auf den neuen Server umstellen, `PORTAL_URL` prüfen, HTTPS-Zertifikat kontrollieren. Im Stack `SECURE_COOKIES`, `TRUST_PROXY` und `HEIMNETZ` wie in [Sicherheit nach außen](sicherheit-nach-aussen.md) setzen (Vorgabe: an, Heimnetz = private Netze); keine Portfreigabe auf den Portal-Port, nach außen nur Pangolin.
10. **Paperless und n8n:** Paperless neu einrichten (`PAPERLESS_ADMIN_PASSWORD` aus dem Tresor). Die Dokumente sind ohne eigene Sicherung verloren; die Verweise im Portal auf Paperless-Dokumente laufen dann ins Leere. n8n-Abläufe aus `docs/n8n/*.json` importieren und die Zugangsdaten eintragen.
11. **Nacharbeit:** Was seit der letzten Sicherung eingegeben wurde, fehlt (höchstens ein Tag). Mitglieder informieren, fehlende Buchungen und Zahlungen nachtragen (Bank- und SumUp-Umsätze erneut abrufen). Ablauf und Dauer im Vorstand protokollieren.

*Vorsorge – damit der Wiederanlauf klappt*
- Im Passwort-Tresor des Vorstands: Zugang zu Hoster und Server, Portainer, alle Stack-Variablen, Nextcloud-Zugang für die Sicherung, **Sicherungs-Passwort (Notfallblatt aus Sicherung → Einrichten, auch ausgedruckt im Vereinsordner)**, Domain/DNS.
- Die Nextcloud steht nicht auf demselben Server wie das Portal (sonst ist die Sicherung nicht außer Haus).
- Paperless-Dokumente außer Haus sichern – noch offen (die Sicherung mit Delta-Load deckt bisher nur die Portal-Datenbank ab).
- **Testen:** Das Portal spielt den jüngsten Stand jeden Sonntag selbst probeweise in eine Prüf-Datenbank ein (Sicherung → „Letzte Prüfung“; jederzeit mit „Testen“ am Stand). Zusätzlich einmal im Jahr den ganzen Wiederanlauf auf einer Testinstanz üben (Schritte 3–8) und das Datum im Vereinshandbuch unter „Voraussetzungen“ eintragen.

## Was im Verein schriftlich hinterlegt sein sollte (außerhalb des Portals)

- Wer Zugang zum Server hat (Hoster, Zugangsdaten im Passwort-Tresor des Vorstands, nicht im Portal).
- Die Variablen des Stacks aus Portainer bzw. der `.env` (ohne sie lässt sich Paperless und n8n nach einem Totalausfall nicht mit den alten Daten starten, siehe Notfall 5).
- Wo die Sicherungen liegen (Nextcloud-Ordner, Server-Ordner) und wer sie lesen kann; Kennwort verschlüsselter Sicherungen.
- Domain, E-Mail-Versand (n8n bzw. SMTP), Paperless – je Dienst: Anbieter, Zugang, Ansprechpartner.
- Dieses Dokument ausgedruckt beim Präsidenten und beim zweiten Administrator.

Test: `server/test/hauptadmin.test.ts`.
