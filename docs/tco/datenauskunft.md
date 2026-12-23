# Datenauskunft

fertig (**Mitglieder → Datenauskunft** `/tco/datenauskunft`, Selbstauskunft in **Mein Bereich → Meine Daten**; Rechte `tco.datenauskunft:display` Auskunft, Protokoll und Löschfristen – vorbelegt für alle Rollen mit `tco.mitglieder:edit` –, `tco.datenauskunft:admin` Einstellungen – vorbelegt für Rollen, die zusätzlich `tco.stammdaten:edit` haben –, `tco.selbstauskunft:display` Selbstauskunft – vorbelegt für die Rolle *Mitglied* und jede Rolle mit *Meine Daten*; Änderungsbelege unter *Datenauskunft*).

**Auskunft nach Art. 15 DSGVO:** Mitglied wählen → alle im Portal zur Person gespeicherten Daten, gegliedert nach Quelle mit Anzahl und Zeilen (Stammdaten, Bankverbindung und Mandate, Verträge und Beiträge, Rechnungen und Verzehr, Halle und Plätze, Sport und Jugendtraining, Vereinsleben, Kommunikation, Benutzerkonto) – als Ansicht, **PDF** im Vereinslayout mit Deckblatt (Verantwortlicher aus den Vereinsdaten, betroffene Person, Datum, Zwecke/Empfänger/Speicherdauer) und **JSON**. Grundlage ist ein **Register der Quellen** (`register.ts`: Titel, Tabelle, Bezugsspalte, Felder, ggf. eigene Bedingung); gelesen wird über die Adressnummer, die zugeordneten Portal-Benutzer und – nur für das E-Mail-Protokoll – die E-Mail-Adresse.

Der Datenbanktest schlägt fehl, wenn eine Tabelle des Schemas `tco` eine Spalte mit „adrnr“ im Namen bekommt, die weder Quelle noch in `AUSNAHMEN` begründet ist – neue Tabellen also im Register ergänzen. **Bankdaten** stehen nur mit `tco.bankdaten:display` im Klartext in der Auskunft, sonst maskiert (auch in der Selbstauskunft – wie in „Meine Daten“); Kennwort-Prüfwerte und Schlüssel werden nie ausgegeben.

**Selbstauskunft:** nur die eigene Person, als PDF oder JSON; interne Notizen, E-Mail-Protokoll und Dokumenteneingang gibt die Verwaltung nach Sichtung heraus.

**Protokoll:** jede erzeugte Auskunft (wer, wann, für wen, Ansicht/PDF/JSON, Bankdaten Klartext oder maskiert) in `tco.da_protokoll` mit Änderungsbeleg.

**Löschfristen:** ausgetretene Mitglieder mit Austritt, „aufbewahren bis“ (Ende des Austrittsjahres + 10 Jahre wegen der Buchungsbelege, einstellbar) und „abgelaufen ab“, Kennzeichen *Frist abgelaufen*, Hinderungsgründe (offene Posten, laufende Verträge, nicht zurückgegebener Hallenschlüssel), CSV-Export. Löschen und Anonymisieren: nächster Abschnitt. Nicht enthalten (steht auch in jeder Auskunft): Dokumente in Paperless, E-Mail-Postfächer, Datensicherungen, namentlich geführte Buchungen des externen Buchungssystems, nicht verknüpfte Online-Anträge.

Kein Rechtsrat: Die Texte sind allgemein gehalten und in **Administration → Einstellungen → TC Oberthal → Mitglieder → Datenauskunft** pflegbar; die Auskunft sichert keine rechtliche Vollständigkeit zu. Migration `129_datenauskunft.sql`; Code `modules/tco/server/datenauskunft/`, `modules/tco/web/datenauskunft/`; Tests `server/test/tco_datenauskunft.test.ts`, `server/test/tco_datenauskunft_regeln.test.ts`)

## Nach dem Austritt: Kontaktdaten entfernen, später anonymisieren (23.12.2026)

Reiter **Löschfristen**, Recht `tco.datenauskunft:bereinigen` (nach der Einführung hat es nur der Administrator). Beides läuft **nur auf Knopfdruck**, ist endgültig und prüft unmittelbar vor dem Löschen noch einmal; ist ein gewähltes Mitglied nicht bereit, ändert sich nichts.

- **Schritt 1 – Kontakt- und Bankdaten entfernen:** frühestens `da_cfg.wartezeit_monate` (Vorgabe 14) nach dem Austritt und nur, wenn nichts offen ist: Rechnungen, Verzehr, Forderungen, Vorkasse, laufende Verträge (auch als Zahler), Hallenschlüssel, künftige Buchungen, Zahler für aktive Mitglieder, weitere Rollen im Portal, Sponsor, Trainer. Entfernt werden Anschrift, Telefon, E-Mail, Geburtsdatum, Geschlecht, Bankverbindung, Mandat, Notizen, Gruppen, LK, Familienverknüpfungen und Kontaktfelder in Turnieren, Umfragen und Verzehrbelegen; der Portal-Zugang wird gesperrt (nicht bei Konten, die auch einem aktiven Mitglied gehören). Es bleiben Name, Mitgliedsnummer, Ein- und Austritt sowie die letzte Antwort zur Foto-Einwilligung als Nachweis für veröffentlichte Bilder.
- **Sperre:** Danach zeigen Mitgliederliste und Stammsatz den Datensatz nur noch mit `tco.fi:display` (Buchhaltung). Wird der Austritt entfernt (Wiedereintritt), entfällt die Sperre von selbst; die Daten sind neu zu erfassen.
- **Schritt 2 – Anonymisieren:** nach Ablauf der Aufbewahrungsfrist, und wenn auch die jüngste Rechnung, der jüngste Verzehrbeleg und die jüngste Zuwendungsbestätigung aus der Frist sind. Ersetzt Name und Nummer im Stammsatz und die mitgeschriebenen Namen an Rechnungen, Einzügen, Zahlungen, Turnieren usw. (`NAMEN` in `bereinigen.ts`).
- **Änderungsbelege:** Die entfernten Werte verschwinden auch dort (`app.allow_audit_purge`, nur innerhalb der Transaktion); dass und wann geändert wurde, bleibt.
- **Bleibt unberührt:** Rechnungen als PDF, Buchungstexte der Bank, Dokumente in Paperless, E-Mail-Protokoll, Bilder in Immich, nuLiga-Listen, Aufnahmeanträge, Datensicherungen. Bilder laufen von Hand, wenn sich jemand meldet.
- **Auswertungen:** Ohne Geburtsdatum und Geschlecht fehlen bereinigte Mitglieder in Altersauswertungen früherer Jahre.
- Code `datenauskunft/bereinigen.ts`, Migration `258_bereinigung_nach_austritt.sql` (`tco.da_bereinigt`), Route `POST /datenauskunft/bereinigen`.
