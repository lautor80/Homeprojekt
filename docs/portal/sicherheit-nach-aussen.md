# Sicherheit nach außen

## Sichere Cookies und Proxy-Vertrauen hinter Pangolin – mit Ausnahme fürs Heimnetz (22.12.2026)

**Ausgangslage:** In den Stack-Dateien für Portainer (`portainer-stack.yml`, `portainer-stack-komplett.yml`) standen `SECURE_COOKIES`
und `TRUST_PROXY` bis 21.12.2026 standardmäßig auf `false`. Hinter Pangolin hatte das zwei Folgen:

1. Das **Sitzungs-Cookie** war nicht auf HTTPS beschränkt – ein Browser hätte es auch über eine unverschlüsselte Verbindung geschickt.
2. Alle Anfragen kamen scheinbar von derselben Adresse (dem Pangolin-Client im Heimnetz). Die **Sperren je Adresse** (Fehlversuche bei
   der Anmeldung, Registrierung, „Passwort vergessen“, öffentliche Formulare) griffen deshalb nicht bzw. hätten alle gemeinsam getroffen.

**Entscheidung (Gespräch 21.12.2026):** beides an, aber das Portal soll im **Heimnetz weiter direkt** über
`http://<server>:<port>` erreichbar bleiben – ohne Umweg über die Pangolin-Adresse. Das ist bewusst etwas weniger streng als
„nur noch HTTPS“.

### Die drei Schalter

| Variable | Vorgabe in den Portainer-Stacks (seit 22.12.2026) | Wirkung |
|---|---|---|
| `SECURE_COOKIES` | `true` | Das Sitzungs-Cookie bekommt `Secure` – der Browser schickt es nur über HTTPS. Ausnahme: siehe `HEIMNETZ`. |
| `TRUST_PROXY` | `true` (= eine Station) | Die Client-Adresse kommt aus dem Eintrag, den **Pangolin selbst** an `X-Forwarded-For` anhängt; was ein Besucher mitschickt, bleibt wirkungslos. Ohne Proxy-Header (direkter Zugriff) gilt die Adresse der Verbindung. |
| `HEIMNETZ` | `192.168.0.0/16,10.0.0.0/8,172.16.0.0/12,127.0.0.0/8` (private Netze) | Anfragen, die **direkt** (ohne `X-Forwarded-For`) **per http** aus einem dieser Netze kommen, bekommen das Cookie **ohne** `Secure` – die Anmeldung im Heimnetz über http funktioniert weiter. Liste von IPv4-Netzen in CIDR-Schreibweise, durch Komma getrennt; `HEIMNETZ=` (leer) schaltet die Ausnahme ab. Ungültige Einträge stehen beim Start als Warnung im Log. |

`docker-compose.yml`/`install.sh`: unverändert – `install.sh` setzt `SECURE_COOKIES` und `TRUST_PROXY` auf `true`, sobald eine Domain
angegeben ist; `HEIMNETZ` ist dort leer und kann in der `.env` ergänzt werden.

### Welche Fälle es gibt

| Zugriff | Weg | Cookie | Sperren je Adresse |
|---|---|---|---|
| von außen | `https://portal.tc-oberthal.de` über Pangolin | `Secure` | je echter Besucher-Adresse |
| im Heimnetz über Pangolin-Adresse | `https://portal.tc-oberthal.de` | `Secure` | je Adresse |
| im Heimnetz direkt | `http://192.168.178.x:8080` | ohne `Secure` (Ausnahme) | je Adresse im Heimnetz |
| im Heimnetz direkt per https (eigenes Zertifikat) | `https://…` | `Secure` | je Adresse |
| direkt von außen (Port offen, sollte nicht sein) | `http://<öffentliche IP>:8080` | `Secure` → Anmeldung über http scheitert | **fälschbar**, siehe Bedingung |

Wichtig: Über Pangolin gilt **immer** `Secure`, auch wenn der Pangolin-Client (Newt) selbst im Heimnetz läuft – maßgeblich ist, ob
die Anfrage einen Proxy-Header trägt.

### Bedingung: nach außen nur Pangolin

`TRUST_PROXY=true` vertraut dem Eintrag in `X-Forwarded-For`. Wäre der Port des Portals **direkt** aus dem Internet erreichbar
(Portfreigabe in der FRITZ!Box), könnte jemand eine fremde Adresse vortäuschen und die Sperren umgehen. Deshalb: **keine
Portfreigabe** auf den Portal-Port, nach außen nur Pangolin. Im Heimnetz ist das Risiko vertretbar (nur eigene Geräte).

### Prüfen, ob es wirkt

1. **Stack aktualisieren:** Portainer → Stacks → Portal → Editor: In `environment` stehen `SECURE_COOKIES: ${SECURE_COOKIES:-true}`,
   `TRUST_PROXY: ${TRUST_PROXY:-true}` und die Zeile `HEIMNETZ`. Unter „Environment variables“ **keine** alten Werte
   `SECURE_COOKIES=false`/`TRUST_PROXY=false` stehen lassen (die hätten Vorrang). „Update the stack“.
2. **Von außen:** `https://portal.tc-oberthal.de` anmelden; in den Entwicklerwerkzeugen des Browsers (Anwendung → Cookies) hat das
   Sitzungs-Cookie das Häkchen **Secure**.
3. **Im Heimnetz direkt:** `http://<server>:8080` anmelden – klappt; das Cookie hat **kein** Secure.
4. **Sperren je Adresse:** Im Log des Portals erscheint nach dem Update **nicht** mehr der Hinweis „Anfragen kommen über einen
   Reverse Proxy, aber TRUST_PROXY ist nicht gesetzt“. Unter Administration → Benutzer stehen bei den Sitzungen die echten
   Adressen der Besucher statt immer derselben.
5. **Gegenprobe:** `HEIMNETZ=` (leer) setzen und neu starten – dann scheitert die Anmeldung über `http://<server>:8080`
   (Cookie kommt nicht an). Danach wieder zurücksetzen.

### Was nach der Umstellung passiert

- Alle sind einmal **neu anzumelden**, wenn ihr Cookie noch aus der Zeit ohne `Secure` stammt (Sitzung läuft sonst einfach weiter, bis sie abläuft).
- Ansonsten ändert sich nichts. Wer über http **und** nicht aus dem Heimnetz zugreift, kommt nicht mehr hinein – das ist gewollt.

Technik: `netzeLesen`, `imNetz`, `cookieSicher` in `server/src/sicherheit.ts`, Cookie in `createSession` (`server/src/auth.ts`),
Einstellung `heimnetz` in `server/src/config.ts`; Tests `server/test/sicherheit.test.ts`.

## Weitere Schutzmaßnahmen

**Sicherheits-Header** auf jeder Antwort (`server/src/sicherheit.ts`, Hook in `app.ts`): `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN` (das Portal lässt sich nicht in fremde Seiten einbetten), `Referrer-Policy: same-origin` (Einmal-Links aus E-Mails stehen in der Adresse und gehen nicht an fremde Seiten), `Permissions-Policy`, über HTTPS zusätzlich `Strict-Transport-Security` (ein halbes Jahr, ohne Subdomains). HTML-Seiten tragen eine **Content-Security-Policy**: Skripte, Verbindungen und Rahmen nur vom Portal selbst, Bilder/Schriften auch eingebettet (`data:`, `blob:` – Logo, QR-Codes, PDF-Vorschau). Die CSP ist als Funktion **„Content-Security-Policy“** abschaltbar (Administration → Einstellungen → Funktionen, App *Einstellungen*, Id `core.sicherheit.csp`; ändern mit `core.funktionen:edit`) – für den Fall, dass eine Seite deswegen nicht funktioniert; die Einstellungen zeigen dann einen Warnhinweis.

Notschalter, falls die Oberfläche ihretwegen gar nicht mehr lädt: Umgebungsvariable `CSP=false` und Neustart. Routen mit eigener CSP (Vorschau fremder Dateien im Maileingang) behalten ihre.

**Anmeldung:** Sperre nach 10 Fehlversuchen je Konto und Adresse sowie nach 30 Fehlversuchen je Adresse über alle Konten (15 Minuten; Durchprobieren vieler Konten) – bewusst keine Sperre je Konto über alle Adressen, damit sich niemand von außen aussperren lässt. Unbekannte Benutzer kosten dieselbe Antwortzeit wie bekannte (kein Rückschluss auf vorhandene Konten), Eingaben sind in der Länge begrenzt, die Zähler der Sperren für API-Schlüssel und „Passwort vergessen“ sind im Speicher gedeckelt; die Anmeldung zählt seit 22.12.2026 im Anmeldeprotokoll der Datenbank (übersteht einen Neustart). **Kennwort ändern** beendet alle anderen Sitzungen des Benutzers.

**Registrierung:** `/platz/registrierung/frei` ist je Adresse begrenzt (120/Stunde); die Bestandsprüfung nennt Vorname und Anfangsbuchstabe nur noch bei Mitgliedern (E-Mail + Geburtsdatum), bei Hallenkunden (nur E-Mail) keinen Namen. `TRUST_PROXY` siehe Installation. Tests `server/test/sicherheit.test.ts`, `server/test/sicherheit_api.test.ts`. Zwei-Faktor, Anmeldeprotokoll, Sitzungen und verschlüsselte Zugangsdaten: siehe [sicherheit-anmeldung-sitzungen.md](sicherheit-anmeldung-sitzungen.md).

**Öffentliche Formulare und persönliche Links (Prüfung 08.12.2026):** Alle Aufrufe ohne Anmeldung – Mitgliedsantrag, Schnuppertraining, Registrierung, Einladung, Quittung Hallenschlüssel, Aufgaben-Link des Vorstands, Turnier-Links, Rückkehr von der Online-Zahlung – bremst eine gemeinsame Stelle (`Bremse` in `server/src/bremse.ts`, gebaut auf `Zaehler`). Bisher hatte jede App einen eigenen Zähler ohne Obergrenze im Speicher, der TRUST_PROXY nicht beachtete: Hinter einem Proxy ohne diese Einstellung teilten sich alle Besucher einen Zähler, nach 30 Einladungen in der Stunde war das Formular für alle gesperrt. Jetzt gilt dieselbe Regel wie bei der Anmeldung (keine Sperre je Adresse, wenn alle dieselbe Adresse haben). Die Grenzen je Aufruf sind unverändert, aber getrennt nach Zweck: Wer eine Seite oft lädt (Beitrittslink, Quittung, Aufgaben-Link, Einladung), verbraucht nicht mehr das Kontingent für das Absenden. Eine Sperrklinke im Test `server/test/bremse_datum.test.ts` verhindert neue eigene Zähler in den Modulen.
