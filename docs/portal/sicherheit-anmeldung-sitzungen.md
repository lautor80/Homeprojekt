# Sicherheit: Anmeldeprotokoll, Sitzungen, Zwei-Faktor-Pflicht, verschlüsselte Zugangsdaten

Umgesetzt am 22.12.2026 nach der Sicherheitsprüfung vom 21.12.2026. Anwenderhandbuch: Kapitel „Sicherheit“
(`modules/tco/anwenderhandbuch/sicherheit.md`) und „Startseite und Benutzermenü“ (Meine Sitzungen).

## Was neu ist

| Thema | Umsetzung | Code |
| --- | --- | --- |
| Vermietung: Dokumente anderer Häuser | `GET /api/m/miete/paperless/:id/datei` prüft bei beschränkten Benutzern, dass das Dokument in ihrem Bereich verknüpft ist (Kostenbeleg des ganzen Hauses, Abrechnung des Hauses bzw. der Wohnung, Vertragsunterlage eines sichtbaren Zählers). Vorher genügte „irgendwo verknüpft“. | `modules/miete/server/dokumentzugriff.ts` `dokumentZugriffPruefen` (aus PR 930, parallel entstanden) |
| Cookie und Proxy | Aus PR 931 übernommen: `SECURE_COOKIES=true` und `TRUST_PROXY=true` als Vorgabe der Portainer-Stacks, Ausnahme direkt per http aus `HEIMNETZ` (`cookieSicher`). `TRUST_PROXY=auto` gibt es zusätzlich als Wahl: eine Station, nur aus dem eigenen Netz (127/8, 10/8, 172.16/12, 192.168/16, 100.64/10 – WireGuard von Pangolin –, fc00::/7, fe80::/10). Siehe [sicherheit-nach-aussen.md](sicherheit-nach-aussen.md). | `server/src/sicherheit.ts` |
| Anmeldeprotokoll | Tabelle `core.anmeldungen` (Migration 039): OK, NOTFALLCODE, FALSCH, UNBEKANNT, GESPERRT, CODE_FALSCH, ABMELDUNG, INAKTIV, WECHSEL, UEBERALL_ABGEMELDET mit Adresse und Browser; ein Jahr aufbewahrt. | `server/src/anmeldeschutz.ts` |
| Sperren nach Fehlversuchen | Zählen jetzt die Zeilen des Protokolls im 15-Minuten-Fenster (je Konto+Adresse nach dem letzten Erfolg, je Adresse) – überstehen einen Neustart. Grenzen unverändert (10/30). | `server/src/routes/auth.ts` |
| Weltenwandler | Änderungsbelege „… im Auftrag von …“ über `core.change_header.echter_benutzer` (PR 932); dazu Protokoll „Benutzer gewechselt“; zu Konten mit Zwei-Faktor (eingerichtet oder Pflicht) nur aus einer Sitzung, die selbst mit zweitem Faktor begann (`core.sessions.zweifaktor`). | `server/src/auth.ts` `changeCtx`, `routes/weltenwandler.ts` |
| Zwei-Faktor-Pflicht je Rolle | `core.roles.zwei_faktor_pflicht` (PR 932, einstellbar unter Administration → Rollen und gesammelt unter System → Sicherheit). Ohne eingerichteten zweiten Faktor antwortet `requireAuth` mit 403 `ZWEI_FAKTOR_PFLICHT` (frei: `/api/auth/*`); die Oberfläche zeigt `ZweiFaktorPflichtSeite`. Abschalten verweigert. | `server/src/auth.ts` `loadUser`, `web/src/App.tsx` |
| Abmeldung bei Inaktivität | Einstellung `sicherheit.inaktiv_minuten` (0 = aus). `core.sessions.zuletzt_aktiv` wird nur aufgefrischt, wenn die Anfrage `x-portal-aktiv: 1` trägt – das setzt `web/src/api.ts`, wenn in den letzten 2 Minuten (über alle Tabs) geklickt/getippt wurde (`web/src/aktivitaet.ts`). | `server/src/auth.ts` |
| Meine Sitzungen | `GET /api/auth/sitzungen`, `DELETE /api/auth/sitzungen/:id` (16 Zeichen Hash-Anfang), `POST /api/auth/sitzungen/abmelden`; Admin: `POST /api/admin/users/:id/sitzungen/beenden` (Knopf „Überall abmelden“ am Benutzer). | `server/src/routes/sicherheit.ts`, `web/src/shell/SitzungenDialog.tsx` |
| App Sicherheit | `/admin/sicherheit`, Rechte `core.sicherheit:display` und `:edit`: Sicherheits-Check, Einstellungen, Anmeldeprotokoll (`GET /api/admin/anmeldungen`). | `web/src/pages/SicherheitPage.tsx` |
| Zugangsdaten verschlüsselt | Mit `PORTAL_SCHLUESSEL` (≥ 16 Zeichen) AES-256-GCM, Format `enc:v1:<Base64>`: `core.verbindungen.geheimnis`, `core.ki_zugang.admin_secret`, `core.zwei_faktor.totp_secret`, `miete.versorgung.zugang_passwort`, `tco.versorgung.zugang_passwort`. Beim Start wird Klartext umgestellt (`allesVerschluesseln`). Ohne Schlüssel bleibt alles Klartext, der Check warnt. | `server/src/geheimnis.ts` |

## Betrieb

- **PORTAL_SCHLUESSEL** im Portainer-Stack eintragen (z. B. `openssl rand -base64 32`) und getrennt von den Sicherungen
  aufbewahren. Ein Wechsel des Schlüssels macht vorhandene Zugangsdaten unlesbar (sie gelten dann als nicht eingetragen und
  müssen neu eingegeben werden); die Zwei-Faktor-Anmeldung müsste dann zurückgesetzt werden. `install.sh`/`update.sh` erzeugen
  den Schlüssel in der `.env` automatisch.
- Ältere Stacks mit `SECURE_COOKIES`/`TRUST_PROXY` auf `false` behalten das – auf `auto` umstellen.
- Tests: `server/test/sicherheit_sitzungen.test.ts`, `server/test/sicherheit.test.ts`, `server/test/miete_zugriff_db.test.ts`.
