# Änderungsbelege

wie CDHDR/CDPOS, per Datenbank-Trigger – lückenlos, unveränderlich, mit Benutzer, Aktion und Begründung

## Sicht je Anwendung

Die Änderungshistorie zeigt nur Belege der Anwendungen (Module), für die ein Benutzer berechtigt ist. Laufen in
einer Installation mehrere Anwendungen (z. B. TC Oberthal, Euroflex, Vermietung), sieht der Kassenprüfer des
Vereins keine Belege aus Euroflex oder der Vermietung – und umgekehrt.

- **Zuordnung eines Belegs:** über das Schema der geänderten Tabelle (`core.change_header.table_name` =
  `<schema>.<tabelle>`, Schema = Modul-Id; `core` = Basis: Benutzer, Rollen, Einstellungen, Anbindungen,
  API-Schlüssel, Jobs).
- **Berechtigt für eine Anwendung** ist, wer mindestens ein Recht daraus hat. Abgeschaltete Rechte
  (Funktionsschalter) zählen nicht. Das Recht `core.audit:display` selbst zählt nicht als Recht der Basis – wer
  nur dieses Recht und Vereinsrechte hat, sieht die Belege des Vereins, aber nicht die von Benutzern und Rollen.
- **Freie Suche** (Protokolle → Änderungsbelege, `core.audit:display`): Belege aller berechtigten Anwendungen.
  Die Auswahl „Objekt“ enthält nur deren Objekttypen; bei mehreren Anwendungen gibt es zusätzlich die Auswahl
  „Anwendung“ (`GET /api/audit?modul=<id>` – nie über die eigene Sicht hinaus). Das Belegrecht allein zeigt
  nichts.
- **Historie eines Objekts** (Knopf „Änderungshistorie“ in den Apps, `GET /api/audit/object/<typ>/<schlüssel>`):
  mit dem Anzeigerecht des Objekttyps – aber nur für die Anwendung, die diesen Typ anmeldet. Gleiche Typnamen in
  zwei Anwendungen (z. B. `ZAEHLER` in Verein und Vermietung) bleiben damit getrennt. Mit `core.audit:display`
  zusätzlich alle Objekte der berechtigten Anwendungen.
- Der Feldschutz (maskierte Bankdaten) gilt unverändert darüber hinaus, siehe
  [Sensible Daten](sensible-daten-feldberechtigungen.md).

Die Regel steht in `server/src/audit-sicht.ts` (ohne Datenbank geprüft in `server/test/audit_sicht.test.ts`, mit
Datenbank in `server/test/audit_module.test.ts`). Neue Module müssen ihre protokollierten Tabellen im eigenen
Schema anlegen – ein Test hält das fest.

Nicht betroffen: die Tabellenansicht (`core.tabellen:display`) liest als Administrationswerkzeug weiterhin alle
Tabellen, auch `core.change_header`.
