-- Vereinshandbuch, Notfallplan „Ausfall Portal, Server oder Administrator“: Kurzfassung zum Totalausfall des Servers
-- (Wiederanlauf aus der Nextcloud-Sicherung) und die Lücke bei den Paperless-Dokumenten. Die ausführliche Anleitung steht im
-- Notfallhandbuch für Administratoren (docs/portal/notfallhandbuch.md, Notfall 5). Geändert werden nur die beiden Sätze aus
-- dem Startinhalt (Migration 194), solange sie unverändert im Kapitel stehen – Änderungen des Vorstands bleiben erhalten.
update tco.hb_kapitel
   set inhalt = replace(inhalt,
         '- **Server oder Hoster fällt aus:** Hoster kontaktieren: [offen: Anbieter, Kundennummer, Support-Telefon].',
         '- **Server oder Hoster fällt aus:** Hoster kontaktieren: [offen: Anbieter, Kundennummer, Support-Telefon].
- **Server ist endgültig verloren (Totalausfall, „Systemtod“):** Neuen Server einrichten, Portal aus dem Stack neu starten und die jüngste Sicherung aus der Nextcloud zurückspielen (Administration → System → Sicherung → „Einrichten“: Ordner und Sicherungs-Passwort vom Notfallblatt eintragen, dann am jüngsten Stand „Zurücksichern“). Was seit der letzten Nacht eingegeben wurde, fehlt und wird nachgetragen. Paperless-Dokumente sind derzeit nicht außer Haus gesichert. Dauer: etwa ein halber bis ganzer Tag. Wer: Hauptadministrator, ersatzweise Person mit Serverzugang'),
       geaendert_am = now(), geaendert_von = 'Migration'
 where teil = 3 and titel = 'Ausfall Portal, Server oder Administrator'
   and position('- **Server oder Hoster fällt aus:** Hoster kontaktieren: [offen: Anbieter, Kundennummer, Support-Telefon].' in inhalt) > 0
   and position('Totalausfall' in inhalt) = 0;

update tco.hb_kapitel
   set inhalt = replace(inhalt,
         '- Kennwort der verschlüsselten Sicherungen ist hinterlegt.',
         '- Kennwort der verschlüsselten Sicherungen ist hinterlegt.
- Die Variablen des Server-Stacks (Datenbank-Passwort, Schlüssel von Paperless und n8n) der Nextcloud-Zugang der Sicherung und das Sicherungs-Passwort (Notfallblatt) liegen im Passwort-Tresor.
- Die Nextcloud mit der Sicherung läuft nicht auf demselben Server wie das Portal: [prüfen: ja/nein]'),
       geaendert_am = now(), geaendert_von = 'Migration'
 where teil = 3 and titel = 'Ausfall Portal, Server oder Administrator'
   and position('- Kennwort der verschlüsselten Sicherungen ist hinterlegt.' in inhalt) > 0
   and position('Variablen des Server-Stacks' in inhalt) = 0;
