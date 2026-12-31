---
titel: Einrichtung von Euroflex
teil: 5
reihenfolge: 10
sichtbar: /admin/einstellungen, /admin/schnittstellen, /admin/funktionen
fuer: Administratoren
stand: 2026-12-31
---
Dieses Kapitel erklärt für Administratoren, wo Euroflex eingerichtet wird: Firmendaten und Bank für die Rechnungen, E-Mail-Texte, die Regeln für Posteingang und Versand, die Leseprofile für „Auftrag aus Beleg“, die Anbindungen an Paperless, Outlook 365 und SAP, die abschaltbaren Funktionen und die Rechte. Für die tägliche Arbeit brauchst du es nicht.

![Administration → Einstellungen mit den Kapiteln von Euroflex (Testdaten)](bilder/einrichtung-einstellungen.png)

## Wo steht was?

| Was | Wo |
| --- | --- |
| Firmendaten, Bank, Zahlungsziel, USt-Satz, Auftragsbedingungen | **Administration → Einstellungen → Euroflex → Firma und Bank** |
| Texte der E-Mails (Deutsch/Englisch) | **… → Euroflex → E-Mail-Texte** |
| Posteingang, Versand und Erinnerung an Frachtführer (Postfächer, Ablageziel, Absender, BCC, Uhrzeit) | **… → Euroflex → Mail-Workflows (Eingang und Versand)** |
| Leseprofile für Auftrag aus Beleg | **… → Euroflex → Leseprofile (Auftrag aus Beleg)** |
| Claude-Verbrauch (Kosten der KI: Claude und OpenAI) | **… → Euroflex → Claude-Verbrauch** |
| Logo der Ausdrucke | **… → Portal → Erscheinungsbild**, Abschnitt Euroflex „Ausdrucke“ (Seitenverhältnis ca. 6:1) |
| Paperless von Euroflex | **Administration → Schnittstellen → Paperless → Paperless-ngx Euroflex** |
| Versand über Outlook 365 (n8n) | **Administration → Schnittstellen → E-Mail → Euroflex E-Mail-Versand (Outlook 365, n8n)** |
| Datenimport aus SAP | **Administration → Schnittstellen → SAP → Datenimport aus SAP** |
| Lokale Auftragsordner nach Paperless | **Administration → Schnittstellen → Paperless → Euroflex: Migration lokaler Auftragsordner** |
| Funktionen ein-/ausschalten | **Administration → Funktionen**, Bereich Euroflex |
| Rechte | **Administration → Rollen**, Bereich Euroflex |

## Firma und Bank

![Kapitel „Firma und Bank“ mit Rechnungssteller, Bank und Rechnung und Auftragsbedingungen (Testdaten)](bilder/einrichtung-firma.png)

- **Rechnungssteller**: **Name** (Pflicht), Ansprechpartner, Straße, PLZ / Ort, Telefon, Fax, **E-Mail (Pflicht für E-Rechnung)**, USt-IdNr., **Steuernummer** (nur für nicht steuerbare Leistungen).
- **Bank und Rechnung**: Bank, IBAN, BIC, **Zahlungsziel (Tage)** (ergibt das Fälligkeitsdatum), **USt-Satz (%)**, **Erste Rechnungsnummer je Jahr**; der Link führt zum Logo.
- **Auftragsbedingungen (Transportauftrag)**: stehen am Ende jedes Transportauftrags an den Unternehmer; Absätze durch eine Leerzeile trennen.
- Darunter **Mein Ablageordner auf diesem PC** (wie in der Auftragsliste) und der Stand von Paperless.
- **Sichern** unten rechts. Fehlen Name oder Bank, zeigt die Auftragsliste einen Hinweis.

## E-Mail-Texte

![Kapitel „E-Mail-Texte“ mit je einem Text für Lieferschein, Rechnung, Transportauftrag und Erinnerung in Deutsch und Englisch (Testdaten)](bilder/einrichtung-mailtexte.png)

Je Dokumentart (Transportauftrag, Lieferschein, Rechnung) und für die **Erinnerung an Frachtführer** ein deutscher und ein englischer Text. Platzhalter: `{ANREDE}` (z. B. „Sehr geehrter Herr Müller“), `{AUFTRAG}`, `{RECHNUNG}`; in der Erinnerung `{ANREDE}`, `{TERMINE}` (die heutigen Lade- und Entladetermine, je Fahrt eine Zeile) und `{ANTWORT}` (Link zur Antwortseite und Antwortformular). Deutsch geht an Empfänger in Deutschland, sonst Englisch. **Sichern**.

## Mail-Workflows: Eingang und Versand

![Kapitel „Mail-Workflows“ mit Eingang (Posteingang) und Versand je Dokumentart (Testdaten)](bilder/einrichtung-mailworkflows.png)

**Eingang (Posteingang)**

| Feld | Wirkung |
| --- | --- |
| **Ablageziel** | **Lokal – Ablageordner des PCs (Unterordner „Eingang“)** oder **Paperless** |
| **Schwelle für einen sicheren Vorschlag (1–100)** | ab diesem Trefferwert ist ein Vorschlag grün |
| **Verarbeitung** | **E-Mail selbst zusätzlich als PDF ablegen**, **Texterkennung (OCR) für Anhänge** |
| **Eingangspostfächer** | Adresse und Bezeichnung je Postfach (**Postfach hinzufügen**); die Bezeichnung erscheint im Posteingang. **Nur diese Absender anzeigen**: Domains (z. B. `kunde.de`) oder E-Mail-Adressen, durch Komma getrennt. **Zu prüfen** zeigt von diesem Postfach dann nur deren E-Mails, die übrigen sind ausgeblendet und lassen sich dort einblenden. Leer = alle |
| **Eingangsrechnungen** | **PDF aufteilen** (Rechnung und Ablieferbelege trennen, eigenen Transportauftrag entfernen), **Rechnungsempfänger prüfen** |
| **Rechnung an frühere Firmierung** | **Nur markieren** oder **Markieren und Reklamation sofort als Entwurf vorbereiten**; Liste der früheren Firmierungen mit USt-IdNr. |
| **Speicherwarnung ab (MB)** | ab dieser Größe der gespeicherten Dateien warnt das Portal |
| **Zugeordnete Dateien aufbewahren** | **Dauerhaft** oder n **Tage, danach löschen**; **In Paperless abgelegte Dateien im Portal löschen** (erst, wenn Paperless sie bestätigt hat) |

![Eingangspostfächer mit dem Feld „Nur diese Absender anzeigen“ (Testdaten)](bilder/eingang-nur-absender.png)

**Versand** – je Dokumentart: **Vorausgewählt** im Dialog „Versenden…“, **Modus** (**Entwurf in Outlook** oder **Senden**), **Absender-Postfach** (leer = Postfach des Benutzers) und bei Rechnungen **BCC** (z. B. Upload-Adresse von DATEV). Eine Rechnung mit eigenem Absender oder BCC geht immer als eigene E-Mail. **Sichern**.

**Eingangsrechnungen an DATEV**

![Abschnitt „Versand“ mit „Eingangsrechnungen an DATEV“: Upload-Adresse, Modus, Absender-Postfach (Testdaten)](bilder/einrichtung-datev.png)

- **DATEV-Upload-Adresse**: dorthin gehen Rechnungen der Unternehmer aus dem Dialog „Versenden…“. Leer = DATEV wird nicht angeboten. Die Adresse ist ein Zugang zu deinem Belegeingang, gib sie nicht weiter.
- **Modus**: **Entwurf in Outlook** oder **Senden** (nur mit der Funktion **Automatisch senden** und dem Recht dazu).
- **Absender-Postfach**: leer = wie bei Rechnungen, sonst das Postfach des Benutzers. Lässt DATEV nur bestimmte Absender zu, muss es dort freigegeben sein.

**Erinnerung an Frachtführer**

![Abschnitt „Erinnerung an Frachtführer“: Lade- und Entladetag, Uhrzeit, Modus, Absender-Postfach (Testdaten)](bilder/einrichtung-erinnerung.png)

Jeder Frachtführer, der heute lädt oder entlädt, bekommt eine E-Mail mit der Bitte um ein Update (siehe [Auftragsliste](kapitel:transport-auftraege)).

- **Absender-Postfach**: Erst wenn hier eine Adresse steht, ist die Erinnerung **aktiv**. Antworten landen in diesem Postfach. Damit das Portal ausgefüllte Antwortformulare selbst liest, muss n8n auch dieses Postfach abrufen – das richtet euer Administrator einmal ein.
- **Link zur Antwortseite**: Er steht nur in der E-Mail, wenn unter **Einstellungen → Allgemein** die **Portal-Adresse** eingetragen ist. Die Frachtführer müssen sie aus dem Internet erreichen.
- **Freigabe**: Das Absender-Postfach muss in Microsoft 365 für die n8n-App freigegeben sein, wie die Postfächer der Benutzer.
- **Erinnern**: **am Ladetag**, **am Entladetag** oder beides.
- **Uhrzeit**: 11:30 Uhr, änderbar. Sie ist zugleich der Plan des Jobs **Frachtführer an Update erinnern** unter **Administration → System → Jobs**; dort siehst du auch jeden Lauf.
- **Modus**: **Entwurf in Outlook** (Vorgabe, jemand prüft und sendet) oder **Senden** (nur mit der Funktion **Automatisch senden**).

## Leseprofile (Auftrag aus Beleg)

![Kapitel „Leseprofile“ mit Layout, Bezeichnung, Aktiv und bevorzugtem Kunden (Testdaten)](bilder/einrichtung-leseprofile.png)

Je Layout, das die Erkennung kennt (Bestellung über Frachtkosten, Ladeauftrag, Allgemein), eine Zeile: **Bezeichnung**, **Aktiv** (abgeschaltete Profile werden nicht verwendet) und **Bevorzugter Kunde**, der bei mehreren passenden Kontakten gewählt wird. **Sichern** je Zeile. Recht **Leseprofile pflegen**.

## Schnittstellen

![Administration → Schnittstellen, Reiter SAP mit dem Datenimport von Euroflex (Testdaten)](bilder/einrichtung-schnittstellen.png)

- **Paperless-ngx Euroflex**: Adresse und API-Token des eigenen Paperless von Euroflex. Ohne Eintrag landet nichts in Paperless, nur im Ablageordner. Euroflex-Dokumente bekommen dort das Feld **Auftrag** und den Kunden als Korrespondenten.
- **Euroflex E-Mail-Versand (Outlook 365, n8n)**: Adresse des n8n-Workflows, Webhook-Schlüssel (in n8n Name `X-Euroflex-Key`), feste zweite Adresse für Kopien, Zuordnung `benutzername=adresse` für die Postfächer, Höchstgröße je Vorgang. Ohne Postfach-Zuordnung gilt die E-Mail-Adresse des Benutzers.
- **Datenimport aus SAP**: CSV-Dateien des SAP-Exports in die Fläche ziehen; jede Datei wird am Spaltenkopf erkannt und geprüft (**Datei**, **Status**, **Sätze**, **Hinweis**). **Neuaufbau** löscht vorher Aufträge, Stops, Träger und Adressen und verlangt einen Grund – vorher eine Sicherung ziehen. Recht **CSV-Import aus SAP**.
- **Migration lokaler Auftragsordner**: liest einen Auftragsordner auf dem PC und überträgt die Dateien nach Paperless (Feld „Auftrag“, Datum der Datei, Kunde als Korrespondent); Filter **nur offene**, **auch Ordner, deren Auftrag es im Portal nicht gibt**, **Übertragen** je Datei oder alle, **Anhalten**.

## Funktionen ein- und ausschalten

![Administration → Funktionen, Bereich Euroflex (Testdaten)](bilder/einrichtung-funktionen.png)

Unter **Administration → Funktionen** lassen sich einzelne Teile von Euroflex für alle abschalten, z. B. **Rechnungen erstellen**, **Lade- und Entladezeiten in der Auftragsliste**, **Abrechnungsstatus**, **Belege in Paperless in der Auftragsliste**, **Zahlungseingang erfassen**, **Tabellen anpassen**, **Versand- und Druckdialoge sofort schließen**, **Vorschläge beim Erfassen der Stops**, **Auftrag aus Beleg**, **Belege automatisch in Paperless ablegen**, **Versenden über Outlook 365**, **Automatisch senden**, **Absender-Postfach je Dokumentart und BCC**, **Posteingang**, **E-Mail-Eingang über n8n**, **Auftrag aus Posteingang anlegen**, **Leseprofile pflegen**, **Datenimport aus SAP**, **Täglicher Abruf** des Claude-Verbrauchs. Jede Zeile erklärt, was abgeschaltet wegfällt.

## Rechte vergeben

![Administration → Rollen mit einer Rolle „Disposition“ für Euroflex (Testdaten)](bilder/einrichtung-rollen.png)

Unter **Administration → Rollen** stehen die Rechte von Euroflex nach App geordnet (Aufträge, Posteingang, Kontakte, Produkte und Wertelisten, Claude-Verbrauch). Eine Übersicht steht in [Euroflex auf einen Blick](kapitel:transport-einstieg). Bewährt: eine Rolle **Disposition** (Aufträge anlegen und ändern, Kontakte, Posteingang, Versenden) und eine Rolle **Buchhaltung** (zusätzlich Rechnungen erstellen, Zahlungseingang). **Rechnungen entfernen** und **Stammdaten pflegen** nur wenigen geben.

## Umzug in ein eigenes Portal

![Dialog „Euroflex aus Nextcloud übernehmen“ mit der Vorschau, was übernommen wird (Testdaten)](bilder/einrichtung-umzug.png)

Zieht Euroflex auf einen eigenen Server, holt sich das neue Portal alles aus der täglichen Sicherung des bisherigen Portals in der Nextcloud. Der Knopf erscheint nur in einem Portal, in dem ausschließlich Euroflex aktiv ist (`PORTAL_MODULES=transport`).

1. Das neue Portal in Portainer mit der Datei `portainer-stack-euroflex.yml` anlegen: Inhalt unter **Stacks → Add stack → Web editor** einfügen, unter **Environment variables** `POSTGRES_PASSWORD` (neues Zufallspasswort) und `PORTAL_URL` (Adresse des Portals) eintragen, **Deploy the stack**. Danach im Browser den ersten Administrator anlegen. Beide Portale müssen dieselbe Version haben. Steht im bisherigen Stack ein **PORTAL_SCHLUESSEL**, muss er mit demselben Wert auch in den neuen; steht dort keiner, braucht der neue auch keinen.
2. Im bisherigen Portal unter **Administration → System → Sicherung → Täglicher Export in die Nextcloud** das Format **Einzelne XML-Dateien** wählen, bei Bedarf **Änderungsbelege mitsichern** ankreuzen, **Speichern**, dann **Jetzt exportieren**. Ab hier dort nichts mehr erfassen.
3. In der Nextcloud ein eigenes App-Passwort für die Übernahme anlegen.
4. Im neuen Portal unter **Administration → System → Sicherung** auf **Euroflex aus Nextcloud übernehmen**, Zugang und Ordner eintragen, **Sicherungen suchen**, Vorschau prüfen, **WIEDERHERSTELLEN** eingeben, **Jetzt übernehmen**.
5. Das App-Passwort in der Nextcloud wieder löschen. Danach unter **Schnittstellen** die Adressen von Paperless und n8n prüfen.

- **Übernommen werden:** Aufträge, Rechnungen, Kontakte, Posteingang mit Dateien, Firmendaten, Texte und Regeln, Nummernkreise, Anbindungen mit Zugangsdaten, API-Schlüssel, Funktionen, Tabellen-Varianten, E-Mail-Protokoll, dazu die Rollen mit Euroflex-Rechten und deren Benutzer mit ihrem Kennwort. Rechte für andere Bereiche fallen weg.
- **Nicht übernommen werden:** Daten anderer Bereiche, Administratoren ohne Euroflex-Rolle, Name und Logo des Portals. Die Anmeldung bei Outlook liegt in n8n und zieht mit n8n um, Dokumente mit Paperless.
- **Wer darf:** Recht *Sicherungen hochladen und zurücksichern*.
- **Ohne PORTAL_SCHLUESSEL** stehen die Zugangsdaten unverschlüsselt in der Datenbank und in den Sicherungen; **Administration → System → Sicherheit** weist darauf hin. Du kannst den Schlüssel später im Stack ergänzen, das Portal verschlüsselt dann beim nächsten Start.
- **Wiederholen:** jederzeit möglich, zum Beispiel für eine Probe vorab. Der neue Lauf ersetzt die Euroflex-Daten vollständig, vorher entsteht eine Sicherheitskopie.

Wie du das Portal später auf eine neue Version bringst, steht in [Portal aktualisieren](kapitel:transport-portal-aktualisieren).

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| E-Rechnung meldet fehlende Angaben | **Firma und Bank**: E-Mail, USt-IdNr., IBAN prüfen. |
| Versand: „n8n hat den Webhook-Schlüssel abgelehnt“ | In n8n heißt der Header `X-Euroflex-Key`, der Wert muss genau dem Schlüssel im Portal entsprechen. |
| Posteingang bleibt leer | Funktion **E-Mail-Eingang über n8n** an? API-Schlüssel mit dem Recht für die Schnittstelle in n8n hinterlegt? Läuft der n8n-Workflow? |
| Übernahme meldet, dass die Zugangsdaten nicht passen | Das bisherige Portal hat einen **PORTAL_SCHLUESSEL**: denselben Wert im neuen Stack beim Dienst `app` unter `environment` eintragen und den Stack neu bereitstellen. |
| Rechnungsnummern beginnen falsch | **Erste Rechnungsnummer je Jahr** in **Firma und Bank** prüfen (gilt für neue Jahre). |
