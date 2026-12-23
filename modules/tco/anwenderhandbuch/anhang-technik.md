---
titel: Technik: Einstellungen und Schnittstellen
teil: 8
reihenfolge: 10
sichtbar: /admin/einstellungen, /admin/schnittstellen, /admin/funktionen, /admin/jobs, /admin/sicherung
fuer: Administratoren
stand: 2026-12-22
---
Dieses Kapitel erklärt für Administratoren, wie das Portal technisch aufgebaut ist, wo du was einstellst und was eine Einstellung bewirkt. Für die tägliche Arbeit im Verein brauchst du es nicht.

## Wie das Portal aufgebaut ist

Das Portal läuft auf einem eigenen Server in Docker. Dazu gehören mehrere Bausteine:

![Tabellenansicht nach Bereich: je Modul ein eigenes Schema (core, miete, tco …) mit seinen Tabellen](bilder/tabellenansicht.png)

| Baustein | Aufgabe |
| --- | --- |
| Portal (app) | Die Anwendung selbst: Oberfläche, Regeln, Berechnungen. |
| Datenbank (PostgreSQL) | Alle Daten des Portals. |
| Gotenberg | Wandelt Seiten in PDF um, etwa Rechnungen und Formulare. |
| Sicherung (backup) | Sichert die Datenbank jede Nacht. |
| Caddy (optional) | Stellt das Portal über HTTPS mit eigenem Zertifikat bereit. |
| Paperless (optional) | Dokumentenablage für Belege, Rechnungen, Protokolle und Mitgliederakten. |
| n8n (optional) | Ablaufsteuerung: E-Mails senden und empfangen, Schulferien, Trainerstunden. |

Immich, Nextcloud, WordPress, Facebook, Instagram, SumUp und PayPal sind eigene Systeme außerhalb des Portals. Das Portal spricht sie über die Schnittstellen an.

```ablauf
Mitglied: Arbeitet im Portal
Portal: Speichert in der Datenbank
Portal: Ruft n8n oder Paperless
n8n: Sendet E-Mail
```

## Wo stelle ich was ein?

![Administration → Einstellungen: links die Bereiche je Modul, rechts die Reiter, hier Tennishalle → Abrechnung (Beispiel mit erfundenen Namen)](bilder/einstellungen-tennishalle.png)

| Was | Wo | Wirkung |
| --- | --- | --- |
| Server, Ports, Passwörter der Datenbank, aktive Module, Sicherungsordner, Uhrzeit der Datenbanksicherung | Datei .env auf dem Server (wird bei der Installation erzeugt) | Gilt erst nach Neustart der Container. Nur mit Zugang zum Server änderbar. |
| Vereinsname, Logo, Farbe, Portal-Adresse | Administration → Einstellungen → Portal | Erscheint in Kopfzeile, PDFs und E-Mails. Die Portal-Adresse steht in allen Links, etwa in Einladungen und QR-Codes. |
| Fachliche Regeln: Preise, Fristen, Konten, Texte | Administration → Einstellungen, je Fachkapitel | Wirkt sofort für alle. Jede Änderung steht in den Änderungsbelegen. |
| Zugänge zu anderen Systemen | Administration → Schnittstellen | Siehe [Technik: Schnittstellen im Einzelnen](kapitel:tco-anhang-schnittstellen). |
| Apps ein- und ausschalten, Zeitraum je App | Administration → Funktionen | Aus heißt: für alle unsichtbar, Daten bleiben. |
| Hintergrundläufe | Administration → System → Jobs | Plan und Einplanung je Job, etwa Mahnwesen, Sammelversand, Erinnerungen, nuLiga-Abgleich, Sicherung. |
| Wer darf was | Administration → Benutzerverwaltung | Rollen und Berechtigungen, siehe [Benutzer und Rollen](kapitel:tco-benutzer-rollen). |

## Angebundene Dienste und was sie bewirken

![Schnittstelle E-Mail-Versand über n8n mit Ersatzabsender je Anwendung (Adresse verfremdet, Schlüssel verdeckt)](bilder/schnittstellen-email.png)

| Dienst | Wofür das Portal ihn nutzt | Ohne ihn |
| --- | --- | --- |
| n8n Mailversand | Alle ausgehenden E-Mails. | Es geht keine E-Mail hinaus. Das Portal zeigt das an, statt still zu scheitern. |
| n8n Maileingang | Liest das Postfach für Belege und Rückmeldungen wie Unzustellbar-Meldungen. | Dokumenteneingang und Unzustellbar-Vermerke bleiben leer. |
| Paperless | Ablage aller Dokumente, Belege zu FI-Buchungen, Freigabelinks in E-Mails. | Dokumente bleiben ohne Ablage, Belege lassen sich nicht verknüpfen. |
| Nextcloud | Tägliche Sicherung außer Haus, Ablage des Dokumenteneingangs. | Die Sicherung liegt nur auf dem Server. Der Arbeitsvorrat warnt. |
| nuLiga (öffentliche Seiten) | Medenspiele in den Kalender, Meldelisten, Spielberichte der Auswärtsspiele. Ohne Zugangsdaten. | Medenspiele müssen von Hand angelegt werden. |
| Immich | Bilder zu Veranstaltungen, in Folien und Beiträgen. | Im Vereinskalender lassen sich keine Bilder hochladen. Folienbilder bleiben im Portal. Der Knopf „Aus Immich“ fehlt. |
| WordPress, Facebook und Instagram | Beiträge aus „Veröffentlichen“. Die Homepage holt außerdem Termine, Ergebnisse und Sponsoren über das Plugin „TCO Portal“. | Beiträge bleiben im Portal. |
| SumUp und PayPal | Sofort bezahlen, auch die Vorkasse neuer Hallennutzer. | Bezahlt wird per Überweisung oder Lastschrift; Vorkasse gilt dann nicht, neue Hallennutzer buchen auf Rechnung. |
| Web-Push | Nachrichten aufs Handy. Die Schlüssel erzeugt das Portal selbst. | Es kommen nur E-Mails. |
| KI (optional) | Liest Fotos von Spielberichtsbögen vor. Nur wenn auf dem Server ein Schlüssel hinterlegt ist. | Spielberichte werden von Hand erfasst. |

## Sicherung und Wiederherstellung

![Sicherung in die Nextcloud: letzte Sicherung, übertragene Änderungen, belegter Platz, letzte Prüfung und die Stände](bilder/sicherung-kopia.png)

- Jede Nacht sichert der Baustein „backup“ die Datenbank, Uhrzeit und Aufbewahrung stehen in der .env.
- Unter **Administration → System → Sicherung** erstellst du zusätzlich Sicherungen aller Daten und Einstellungen und lädst sie herunter.
- **Sicherung in die Nextcloud:** Ist sie eingerichtet und eingeschaltet, sichert das Portal jede Nacht die ganze Datenbank in einen Ordner der Nextcloud. Übertragen werden nur die Änderungen, alles ist mit dem Sicherungs-Passwort verschlüsselt. Sonntags prüft das Portal die Sicherung selbst und spielt den jüngsten Stand probeweise in eine eigene Prüf-Datenbank ein.
- Ohne das Sicherungs-Passwort ist keine Sicherung lesbar. Es gehört in den Passwort-Tresor des Vorstands und auf das ausgedruckte Notfallblatt.
- Zurückgesichert wird in der App Sicherung (**Zurücksichern** am Stand) oder mit dem Skript restore.sh auf dem Server.
- Ist der Server ganz verloren, richtest du einen neuen ein, trägst Nextcloud, Ordner und Sicherungs-Passwort ein und sicherst den jüngsten Stand zurück. Die Schritte stehen im Vereinshandbuch unter Notfallplan → „Ausfall Portal, Server oder Administrator“, die Befehle im Notfallhandbuch für Administratoren.
- Die Dokumente in Paperless sind derzeit nicht außer Haus gesichert.

## Sicherheit

![Die Zwei-Faktor-Anmeldung kann jeder Benutzer selbst im Benutzermenü einrichten](bilder/zwei-faktor.png)

- Kennwörter werden nur als Hash gespeichert. Zwei-Faktor-Anmeldung kann jeder Benutzer einschalten, für einzelne Rollen kann der Administrator sie zur Pflicht machen ([Sicherheit](kapitel:tco-sicherheit)).
- Zugangsdaten der Schnittstellen (Tokens, Passwörter, Schlüssel) und die Geheimnisse der Zwei-Faktor-Anmeldung verschlüsselt das Portal, sobald im Stack `PORTAL_SCHLUESSEL` gesetzt ist (mindestens 16 Zeichen, z. B. mit `openssl rand -base64 32` erzeugt). Beim nächsten Start stellt es alles Vorhandene um. Den Schlüssel getrennt von den Sicherungen aufbewahren, zum Beispiel im Passwortmanager: Wer eine Sicherung auf einem neuen Server einspielt, braucht ihn dort auch, sonst müssen alle Zugänge neu eingetragen werden. Angezeigt werden Zugangsdaten nie ganz.
- Jede Änderung an Daten erzeugt einen unveränderlichen Änderungsbeleg, jede Anmeldung einen Eintrag im Anmeldeprotokoll.
- Die Portainer-Stacks setzen `SECURE_COOKIES=true` und `TRUST_PROXY=true`: Das Sitzungs-Cookie ist „nur über HTTPS“, und dem Reverse Proxy (Pangolin) glaubt das Portal die Adresse des Besuchers. Direkt im Heimnetz (Netze in `HEIMNETZ`) geht die Anmeldung weiter über `http://<Server>:<Port>`. Ob das bei dir greift, zeigt der Sicherheits-Check unter **Administration → System → Sicherheit**.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Links in E-Mails zeigen auf die falsche Adresse. | Prüfe die Portal-Adresse unter Einstellungen → Portal. |
| PDFs werden nicht erzeugt. | Der Baustein Gotenberg läuft nicht. Prüfe die Container auf dem Server. |
| Nach einem Update fehlt eine Funktion. | Prüfe unter Funktionen, ob sie ausgeschaltet ist. Neue Funktionen sind manchmal zuerst aus. |
