# Benutzerverwaltung: Rollenmatrix, Prüfung und Verprobung (Administration)

Die Administration hat den Menüpunkt **Benutzerverwaltung** mit **Benutzer**, **Rollen** (Einzelpflege im Dialog) und
**Rollenmatrix** (`/admin/rollenmatrix`, Berechtigung `core.roles:display`; #46). Die Rollenmatrix hat drei Ansichten:

- **Matrix:** Zeilen = Berechtigungen (Modul › Bereich › App), Spalten = Rollen (ohne `ADMIN`). Kästchen setzen und entfernen Rechte;
  Voraussetzungen werden wie im Dialog mitgesetzt bzw. abhängige Rechte mit entfernt. Filter: Suche, Rollenauswahl, „nur vergebene“,
  „nur Unterschiede“. Änderungen mehrerer Rollen werden gesammelt (gelb markiert) und mit **Sichern** in einer Transaktion geschrieben
  (`PUT /api/admin/roles/matrix`, `core.roles:edit`). Der Server lehnt ab, wenn eine Rolle inzwischen geändert wurde (409), bei
  unbekannten Kennungen, Systemrollen und – wie in der Einzelpflege – bei „nur Admin“-Rollen ohne Administrator bzw. mit `core.*`-Rechten.
- **Prüfung** (`POST /api/admin/roles/pruefung`, `core.roles:display`; läuft auch auf dem ungesicherten Stand der Matrix):
  Rollen deckungsgleich (Fehler), Rolle vollständig in einer anderen enthalten (Warnung), Überlappung ab 60 % gemeinsamer Rechte
  (Hinweis), Benutzer mit überflüssiger Rolle (Warnung), Funktionstrennung in einer Rolle oder bei einem Benutzer über mehrere Rollen
  (Warnung; Paare aus `rechteKonflikte` der Module und `coreKonflikte`), fehlende Voraussetzung und unbekannte Kennung (Fehler),
  Rolle leer / ohne Benutzer und Rechte in keiner Rolle (Hinweis). „Vergleichen“ stellt die betroffenen Rollen in der Matrix
  nebeneinander und hebt die betroffenen Rechte hervor. Befunde verhindern das Sichern nicht.
- **Verprobung** (`POST /api/admin/roles/verprobung`, `core.roles:display` und `core.users:display`; liest nur): für einen oder mehrere
  Benutzer (auch „alle Benutzer der Rolle …“, höchstens 200) die wirksamen Rechte mit dem Stand der Matrix einschließlich ungesicherter
  Änderungen – optional mit probeweise zugeordneten Rollen (zusätzlich oder statt der bisherigen). Je Benutzer: Rollen heute und in der
  Probe, Anzahl Rechte und Apps, was dazukommt und wegfällt, Herkunft jedes Rechts (Rolle), Befunde (Funktionstrennung, überflüssige
  Rolle, deaktivierte Rolle, gesperrter Benutzer). „Matrix“ stellt die Rollen der Probe nebeneinander.
- Logik: `server/src/rollenpruefung.ts` (reine Funktionen), Oberfläche `web/src/pages/RollenmatrixPage.tsx` und `RollenMatrix.tsx`,
  Test `server/test/rollenmatrix.test.ts`.

**Selbstbedienungsrechte** (`eigeneDaten: true` im Berechtigungskatalog, z. B. `tco.gutschein:einloesen`, `tco.verzehr:edit`, `tco.arbeitsstunden:melden`, `tco.vorstand:helfer`) bekommen die Anzeigeberechtigung desselben Objekts nicht als automatische Voraussetzung – die wäre ein Verwaltungsrecht über alle Datensätze. Test: `permissions.test.ts` (Mein Bereich setzt nur Rechte aus Mein Bereich voraus).
