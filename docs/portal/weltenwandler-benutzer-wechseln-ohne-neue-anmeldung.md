# Weltenwandler: Benutzer wechseln ohne neue Anmeldung (Berechtigungstests)

Benutzer mit der Rolle **Weltenwandler** (`WELTENWANDLER`, Migration `014_weltenwandler.sql`; gewährt selbst keine Rechte, nur ein
Administrator darf sie ändern) finden im Benutzermenü (Avatar oben rechts) **Benutzer wechseln (Weltenwandler)** mit allen aktiven
Benutzern, die diese Rolle ebenfalls haben. Ein Klick wechselt den Benutzer der laufenden Sitzung – ohne Kennwort, die Seite lädt mit
dessen Rechten neu. Der angemeldete Benutzer ist mit „(Anmeldung)“ markiert und bleibt als Rückweg erreichbar.
Schranken: Ziel muss aktiv sein, die Rolle haben und keinen offenen Kennwortwechsel; zu einem Administrator (Rolle `ADMIN`) nur, wenn
die Sitzung von einem Administrator begonnen wurde (`core.sessions.ursprung_user_id`). API: `GET/POST /api/auth/weltenwandler`;
jeder Wechsel steht im Server-Protokoll.

Zum **Hauptadministrator** wechselt niemand – auch kein anderer Administrator (siehe [Notfallhandbuch](notfallhandbuch.md)).

## Änderungsbelege: „… im Auftrag von …“ (seit 22.12.2026)

Wer über den Weltenwandler als ein anderer Benutzer arbeitet, ändert weiterhin **im Namen dieses Benutzers** (Rechte, `user_id`,
`username` im Beleg). Neu steht zusätzlich der **tatsächlich angemeldete** Benutzer im Beleg: Spalte `core.change_header.echter_benutzer`
(Migration `038_aenderungsbeleg_im_auftrag.sql`, gefüllt per Trigger aus der Sitzungsvariable `app.echter_benutzer`).

- Anzeige in Änderungsbelegen und Historie: **„admin im Auftrag von nils“**.
- Suche nach Benutzer (*Protokolle → Änderungsbelege*) findet Belege sowohl über den angemeldeten als auch über den vertretenen Benutzer.
- Ohne Wechsel bleibt die Spalte leer – alles wie bisher.
- Der Wechsel selbst steht wie bisher im Server-Log („Weltenwandler: Benutzer gewechselt“).

Technik: Sitzung → `req.user.echterBenutzer` (`server/src/auth.ts`), `changeCtx` → `withChange` (`server/src/db.ts`), Ausgabe in
`server/src/routes/audit.ts`. Test: `server/test/api.test.ts` („Weltenwandler …“).
