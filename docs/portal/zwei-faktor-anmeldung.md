# Zwei-Faktor-Anmeldung (freiwillig, je Rolle als Pflicht einschaltbar)

**Entscheidung 08.12.2026:** für alle Benutzer verfügbar, aber freiwillig. Jeder richtet sie selbst im **Benutzermenü → Zwei-Faktor-Anmeldung** ein.

**Ablauf für den Benutzer**
1. „Einrichten“ zeigt einen QR-Code (und den Schlüssel zum Abtippen). Mit einer Authenticator-App scannen – Google/Microsoft Authenticator, 2FAS, die Passwort-App des iPhones o. Ä.
2. Den 6-stelligen Code aus der App eingeben. Erst damit gilt die Zwei-Faktor-Anmeldung.
3. Es erscheinen **10 Notfallcodes** (Form `abcd-efgh`, je einmal verwendbar). Nur dieses eine Mal sichtbar – notieren oder herunterladen.

Danach fragt die Anmeldung nach dem Kennwort zusätzlich nach dem Code. Statt des App-Codes geht auch ein Notfallcode; nach einer solchen Anmeldung erinnert ein Hinweis daran, im Benutzermenü nachzusehen, wie viele noch übrig sind. Dort gibt es auch **„Neue Notfallcodes“** und **„Abschalten“** (beides nur mit Kennwort).

**Pflicht je Rolle (seit 22.12.2026, Standard aus):** Unter *Administration → Benutzer und Rechte → Rollen* hat jede Rolle den
Haken **„Zwei-Faktor-Anmeldung Pflicht“**. Er steht für alle Rollen auf **aus** – solange niemand ihn setzt, bleibt alles freiwillig.
Ist er gesetzt:
- Benutzer mit dieser Rolle (und aktiver Rolle, also nicht im Deaktivierungszeitraum) sehen nach der Anmeldung die Seite
  **„Zwei-Faktor-Anmeldung einrichten“** und kommen erst nach der Einrichtung weiter. Offene Sitzungen trifft das beim nächsten Aufruf.
- Der Server lässt bis dahin nur `/api/auth/…` zu (Anmeldung, Abmeldung, Einrichtung); alles andere antwortet mit 403 und dem Code
  `ZWEI_FAKTOR_PFLICHT`. API-Schlüssel sind ausgenommen.
- **Abschalten** ist für diese Benutzer gesperrt; neue Notfallcodes gehen weiter. Wird der Haken wieder entfernt, gilt wieder „freiwillig“.
- Ein Administrator, der die Zwei-Faktor-Anmeldung eines Benutzers mit Pflicht **zurücksetzt**, schickt ihn damit direkt wieder in die Einrichtung.

**Handy und Notfallcodes verloren:** In der Benutzerverwaltung zeigt die Spalte „2FA“, wer sie eingerichtet hat. Im Benutzer-Dialog setzt **„Zwei-Faktor zurücksetzen“** (Recht `core.users:edit`) sie zurück; der Benutzer meldet sich dann wieder nur mit dem Kennwort an und kann sie neu einrichten. Nur nach sicherer Identifikation der Person. Ausnahme: beim **Hauptadministrator** kann das niemand anderes – Vorgehen siehe [Notfallhandbuch](notfallhandbuch.md).

**Technik**
- TOTP nach RFC 6238 (SHA-1, 30 s, 6 Stellen), Toleranz ±1 Zeitschritt; jeder Code gilt nur einmal (`letzter_schritt`). Umsetzung ohne Fremdbibliothek in `server/src/zweifaktor.ts`, Routen in `server/src/routes/zweifaktor.ts`.
- Tabellen `core.zwei_faktor` (Geheimnis, aktiv seit) und `core.zwei_faktor_codes` (Notfallcodes nur als SHA-256-Hash). Änderungsbelege unter `USER_2FA`, das Geheimnis wird darin maskiert.
- Anmeldung (`/api/auth/login`): Ist sie eingerichtet, antwortet der Server nach richtigem Kennwort mit `{ zweiterFaktor: true, vorgang }` statt einer Sitzung. `/api/auth/login/code` schließt die Anmeldung ab. Der Vorgang lebt 5 Minuten im Speicher und verfällt nach 5 falschen Codes; Fehlversuche zählen zusätzlich je IP-Adresse (wie bei der Kennwortprüfung, mit `TRUST_PROXY`).
- API-Schlüssel sind davon nicht betroffen; sie können die Zwei-Faktor-Anmeldung auch nicht einrichten.
- Der Einmal-Link „Kennwort festlegen“ setzt nur das Kennwort und meldet nicht an – die Zwei-Faktor-Anmeldung bleibt dabei bestehen.

Test: `server/test/zweifaktor.test.ts` (Prüfwerte aus RFC 6238 und der ganze Ablauf über die API).

Pflicht je Rolle: Spalte `core.roles.zwei_faktor_pflicht` (Migration `038_aenderungsbeleg_im_auftrag.sql`), Prüfung in `loadUser`/`requireAuth` (`server/src/auth.ts`), Seite `web/src/shell/ZweiFaktorPflichtSeite.tsx`; Test im selben Testfall.
