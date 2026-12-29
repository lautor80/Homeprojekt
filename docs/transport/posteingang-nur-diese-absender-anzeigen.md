# Posteingang: nur bestimmte Absender anzeigen, Absender suchen

Wunsch eines Anwenders (29.12.2026): Vom Postfach info@ sollen nur die Hauptauftraggeber erscheinen, dazu eine Suche nach Absender.

**Nur diese Absender anzeigen:** *Mail-Workflows → Eingang → Eingangspostfächer*, je Postfach eine Liste von Domains (Subdomains zählen mit) oder Adressen (`eingang.postfaecher[].nurAbsender`, Standard leer = alle). „Zu prüfen“ lässt die übrigen E-Mails weg und nennt ihre Zahl („… ausgeblendet, davon … mit Auftragsvorschlag · Einblenden“). Es wird nur ausgeblendet, nie gelöscht oder abgewiesen: Auch Unternehmer schreiben mit Ablieferbelegen an info@. Immer sichtbar bleiben vorgemerkte E-Mails (sie gehen mit der gesammelten Übergabe hinaus), die Ansichten *Fehler*, *Abgelegt*, *Ignoriert* und die Vorschläge in der Auftragsliste.

**Technik:** `GET /eingang/vorgaenge?status=pruefen&haupt=1` blendet aus, ohne `haupt` kommt alles; die Antwort nennt immer `weitere: { anzahl, mit_vorschlag }`. Der Ausschluss läuft in der Datenbank, damit ausgeblendete E-Mails die Grenze von 500 Zeilen nicht aufbrauchen.

**Unterschied zu den Absenderregeln in n8n** ([posteingang-absenderregeln-und-pause.md](posteingang-absenderregeln-und-pause.md)): Dort werden E-Mails gar nicht erst geladen und fehlen im Portal ganz. Die Einstellung hier wirkt sofort, auch auf schon geladene E-Mails, und ist ohne n8n pflegbar.

**Absender suchen:** Feld über dem Absenderbaum, jedes Wort muss in Name oder Adresse vorkommen (`absenderSuchen` in `web/eingang/absenderbaum.ts`). Nach dem Ablegen folgt die nächste E-Mail innerhalb der Suche bzw. des Absenderfilters.

Tests: `server/test/transport_eingang.test.ts`, `transport_mailworkflows.test.ts`, `transport_absenderbaum.test.ts`
