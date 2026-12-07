# Zugänge → Zuordnung (Benutzer ↔ Mitglied)

Die Auswahl im Dropdown wird auch übernommen, wenn der Name im Mitgliederstamm doppelte, geschützte oder abschließende Leerzeichen bzw. eine andere Unicode-Schreibweise enthält (`web/src/components/auswahlSuche.ts`, gilt für alle `AuswahlBox`-Felder). Im Dropdown steht hinter der Mitgliedsnummer, welchen Benutzern das Mitglied bereits zugeordnet ist. Scheitert die Zuordnung, springt die Seite zur Fehlermeldung oben und das Feld zeigt wieder den gespeicherten Stand. Tests: `server/test/auswahl_suche.test.ts`, `server/test/tco_platz.test.ts`
