# E-Mail-Versand (n8n)

Alle E-Mails des Portals (Rechnungen, Verzehr, Mitglieder, Registrierung, Mitgliedsanträge, Kennwort-Links) laufen über **einen**
n8n-Workflow: [`docs/n8n/tco-mailversand.json`](../n8n/tco-mailversand.json), Anleitung und Aufrufformat in
[`docs/n8n/MAILVERSAND.md`](../n8n/MAILVERSAND.md). Einbindung im Portal: *Administration → Schnittstellen → Anbindungen → E-Mail-Versand (n8n)*
(Webhook-URL, Schlüssel, Ersatzabsender je Anwendung). Ausnahme: Euroflex sendet E-Mails zum Auftrag über einen eigenen Workflow mit Outlook 365
([`docs/n8n/EUROFLEX-MAILVERSAND.md`](../n8n/EUROFLEX-MAILVERSAND.md)).

**Absender** – genommen wird die erste Adresse, für die n8n ein SMTP-Konto hat (`KONTEN` im Knoten „Mail aufbereiten“):

1. **der Bearbeiter** – der angemeldete Benutzer, der den Versand auslöst (seine E-Mail aus der Benutzerverwaltung, Name „Anzeigename | Verein“);
2. **Ersatz je Anwendung** aus den Stammdaten (`*` = alle übrigen Anwendungen);
3. **Standard** des Workflows.

| Absender | SMTP-Knoten in n8n |
|---|---|
| torsten.laub@tc-oberthal.de (Standard) | „E-Mail senden (SMTP)“ |
| benjamin.hartyniuk@tc-oberthal.de | „E-Mail senden (SMTP Benjamin)“ |

Hat der Bearbeiter kein SMTP-Konto, geht die Mail über Ersatz bzw. Standard und **Antworten gehen per Reply-To an den Bearbeiter**
(außer bei vorgegebener Antwortadresse oder wenn er selbst Empfänger ist). Ohne Anmeldung (Registrierung, Online-Antrag,
Passwort vergessen) und in Hintergrundläufen gilt immer Ersatz bzw. Standard. Technisch kennt `mailSenden` den Bearbeiter über den
Anfragekontext (`server/src/kontext.ts`, AsyncLocalStorage) – Aufrufer müssen nichts durchreichen; `persoenlich: false` schaltet das ab.
Der Kern nutzt den Versand des Moduls über `ServerModule.mailer` (Kennwort-Links).

Weiterer eigener Absender: Adresse in `KONTEN` eintragen, SMTP-Knoten mit eigenen Zugangsdaten anlegen und im Knoten „SMTP-Konto“ eine Regel ergänzen.
