---
titel: Sicherheit
teil: 7
reihenfolge: 35
apps: /admin/sicherheit
fuer: Administratoren
stand: 2026-12-22
---
In der App **Sicherheit** siehst du auf einen Blick, wie gut das Portal geschützt ist, legst fest, welche Rollen die Zwei-Faktor-Anmeldung brauchen und wann eine Sitzung ohne Bedienung endet, und liest das Anmeldeprotokoll aller Benutzer.

Du findest sie im Menü unter **Administration → System → Sicherheit**.

![App Sicherheit: oben der Sicherheits-Check mit Warnungen und Hinweisen, darunter die Einstellungen (Testdaten)](bilder/sicherheit.png)

## Die Seite auf einen Blick

| Bereich | Was er zeigt |
| --- | --- |
| Sicherheits-Check | Jeder Prüfpunkt mit grünem (in Ordnung), blauem (Hinweis) oder orangem Rand (Warnung). Bei Hinweisen und Warnungen steht darunter **Was tun**. |
| Einstellungen | Abmeldung bei Inaktivität in Minuten und die Zwei-Faktor-Pflicht je Rolle. **Sichern** übernimmt beides. |
| Anmeldeprotokoll | Jede Anmeldung, jeder Fehlversuch, jede Sperre, Abmeldung und jeder Benutzerwechsel mit Zeit, Konto, Adresse und Gerät. |

## Der Sicherheits-Check

Das Portal prüft bei jedem Öffnen der Seite:

| Prüfpunkt | Warnung, wenn … |
| --- | --- |
| Sitzungs-Cookie | du das Portal per HTTPS aufrufst, das Cookie aber nicht als „nur über HTTPS“ markiert ist. |
| Adresse der Besucher | Anfragen über einen Reverse Proxy (z. B. Pangolin) kommen, das Portal ihm aber nicht vertraut. Dann sehen alle Besucher gleich aus, die Sperre je Adresse wirkt nicht. |
| Administratoren | ein aktiver Administrator keine Zwei-Faktor-Anmeldung hat. |
| Zwei-Faktor-Pflicht | (Hinweis) keine Rolle sie verlangt. |
| Abmeldung bei Inaktivität | (Hinweis) sie aus ist. |
| Zugangsdaten | Tokens und Passwörter zu Paperless, n8n, SumUp, PayPal und anderen Diensten im Klartext in der Datenbank liegen, also auch in jeder Sicherung. |
| Content-Security-Policy | der Schutz gegen eingeschleuste Skripte abgeschaltet ist. |
| API-Schlüssel | (Hinweis) aktive Schlüssel kein Ablaufdatum haben. |
| Fehlversuche | es in den letzten 24 Stunden mehr als 50 fehlgeschlagene Anmeldungen gab. |

Was bei **Was tun** steht, betrifft teils den Server, zum Beispiel einen Eintrag im Portainer-Stack. Das erledigt der technische Administrator, siehe [Anhang: Technik](kapitel:tco-anhang-technik).

## Zwei-Faktor-Pflicht je Rolle

![Einstellungen: Minuten bis zur Abmeldung und je Rolle ein Haken für die Zwei-Faktor-Pflicht, in Klammern Benutzer und wie viele noch ohne zweiten Faktor sind (Testdaten)](bilder/sicherheit-einstellungen.png)

Denselben Haken gibt es auch direkt an der Rolle unter **Administration → Rollen** (siehe [Benutzer und Rollen](kapitel:tco-benutzer-rollen)); beide Stellen zeigen denselben Stand.

Hakst du eine Rolle an, gilt für jeden Benutzer mit dieser Rolle:

1. Nach dem nächsten Klick sieht er nur noch die Seite **Zwei-Faktor-Anmeldung einrichten**. Das gilt auch für Sitzungen, die schon laufen.
2. Er richtet sie mit **Jetzt einrichten** ein, wie unter [Startseite und Benutzermenü](kapitel:tco-startseite) beschrieben, und arbeitet danach normal weiter.
3. Abschalten kann er sie nicht mehr. Verliert er sein Handy, setzt du sie unter **Benutzer** zurück. Bei der nächsten Anmeldung muss er sie neu einrichten.

![Seite für Benutzer, deren Rolle die Zwei-Faktor-Anmeldung verlangt: Jetzt einrichten oder Abmelden (Testdaten)](bilder/sicherheit-pflicht.png)

Empfehlung: Pflicht für **Administrator**, **Vorstand** und **Kassenwart**, also für alle, die Bank- und Mitgliederdaten sehen oder Rechte vergeben.

## Abmeldung bei Inaktivität

Trägst du zum Beispiel **60** ein, endet eine Sitzung nach 60 Minuten ohne Klick, Tippen oder Wischen. Das Portal zeigt dann die Anmeldeseite. Offene Fenster, die nur im Hintergrund nachfragen (Glocke, Arbeitsvorrat), halten die Sitzung nicht wach. **0** schaltet die Abmeldung ab. Unabhängig davon endet jede Anmeldung nach 12 Stunden.

> Ein Tablet an der Theke soll den ganzen Abend angemeldet bleiben? Dann gib ihm ein eigenes Konto, das nur die Theke darf, und wähle die Zeit so, dass ein Abend ohne Bestellung reicht.

## Das Anmeldeprotokoll

![Anmeldeprotokoll mit Filtern nach Zeitraum, Ergebnis und Konto; Fehlversuche in Rot (Testdaten)](bilder/sicherheit-protokoll.png)

| Spalte | Inhalt |
| --- | --- |
| Zeit | wann |
| Konto | Anzeigename und Benutzername. Bei unbekannten Konten steht nur, was eingetippt wurde. |
| Ergebnis | Angemeldet, Angemeldet mit Notfallcode, Kennwort falsch, Konto unbekannt, Code falsch, Gesperrt, Abgemeldet, Abgemeldet wegen Inaktivität, Benutzer gewechselt, Überall abgemeldet. Fehlversuche stehen in Rot. |
| Adresse | IP-Adresse des Besuchers |
| Gerät | Browser und System, z. B. „Chrome auf Windows“ |
| Info | z. B. „mit zweitem Faktor“, wer den Benutzer gewechselt hat, wie viele Sitzungen beendet wurden |

Einträge bleiben ein Jahr. Aus denselben Einträgen zählt das Portal die Fehlversuche für die Sperren. Eine Sperre endet deshalb nicht mehr, wenn der Server neu startet.

## Funktionen im Einzelnen

### Sicherheit: Sichern
- **So geht es:** Minuten eintragen und/oder Haken bei den Rollen setzen → **Sichern**.
- **Wer darf:** Administrator (Recht „Sicherheit: Zwei-Faktor-Pflicht je Rolle und Abmeldung bei Inaktivität einstellen“).
- **Danach:** Gilt sofort für alle laufenden Sitzungen. Die Änderung steht in den Änderungsbelegen.

### Anmeldeprotokoll: Zeitraum, Ergebnis, Suche
- **So geht es:** Zeitraum (Heute bis 365 Tage) und Ergebnis wählen. Im Suchfeld Konto, Name oder Adresse eintippen, mit Enter suchen.
- **Wer darf:** Administrator (Recht „Sicherheit: Sicherheits-Check und Anmeldeprotokoll aller Benutzer ansehen“).
- **Danach:** Höchstens 1000 Einträge, die neuesten zuerst.

### Aktualisieren
- **So geht es:** Knopf **Aktualisieren** oben rechts.
- **Wer darf:** wie oben.
- **Danach:** Check, Einstellungen und Protokoll werden neu geladen.

### Benutzer: Überall abmelden
- **So geht es:** **Administration → Benutzer** → Benutzer öffnen → **Überall abmelden**.
- **Wer darf:** Administrator (Recht „Sicherheit: … Sitzungen anderer Benutzer beenden“).
- **Danach:** Alle Sitzungen des Benutzers auf allen Geräten enden. Er muss sich neu anmelden. Sinnvoll, wenn ein Handy verloren ging oder jemand den Verein verlässt.

### Meine Sitzungen (jeder Benutzer)
- **So geht es:** Benutzermenü → **Meine Sitzungen**. Siehe [Startseite und Benutzermenü](kapitel:tco-startseite).
- **Wer darf:** jeder Angemeldete, nur für sich selbst.
- **Danach:** **Beenden** meldet ein einzelnes anderes Gerät ab, **Überall sonst abmelden** alle außer dem eigenen.

## Gut zu wissen

- Wechselt ein Weltenwandler in einen anderen Benutzer, steht in den Änderungsbelegen „… im Auftrag von …“, im Anmeldeprotokoll „Benutzer gewechselt“ mit dem Namen dahinter. Zu einem Konto mit Zwei-Faktor-Anmeldung wechselt nur, wer sich selbst mit zweitem Faktor angemeldet hat.
- Die Sperren nach Fehlversuchen: 10 falsche Kennwörter je Konto und Adresse oder 30 je Adresse über alle Konten sperren für 15 Minuten. Ein Konto lässt sich von außen nie ganz aussperren.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Jemand wird ständig abgemeldet | Minuten bei **Abmeldung bei Inaktivität** erhöhen. |
| Ein Benutzer kommt nach dem Einschalten der Pflicht nicht weiter, weil er kein Smartphone hat | Haken bei seiner Rolle wieder entfernen oder ihm eine Rolle ohne Pflicht geben. Authenticator-Apps gibt es auch für den Rechner, z. B. die Passwort-App von Windows oder macOS. |
| Im Check steht „Reverse Proxy ohne Vertrauen“ | Im Portainer-Stack `TRUST_PROXY=true` setzen und neu bereitstellen. |
| Im Check steht „Zugangsdaten unverschlüsselt“ | Im Portainer-Stack `PORTAL_SCHLUESSEL` setzen (siehe [Anhang: Technik](kapitel:tco-anhang-technik)). |
