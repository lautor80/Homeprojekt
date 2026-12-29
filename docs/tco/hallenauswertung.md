# Hallenauswertung

Konzept 17.12.2026 (Mockup: Projektordner `Konzepte/hallenbuchung-auswertung/`), Variante B in Stufen:

1. **Stufe 1** – Auswertungs-Designer: zweites Gruppenfeld + Heatmap, neue Felder der Hallenbuchungen (siehe [auswertungen.md](auswertungen.md)).
2. **Stufe 2** – App **Hallenauswertung** (`/tco/hallenauswertung`, eigenes Recht `tco.halle:auswertung` seit Migration 211, vorbelegt für alle Rollen mit `tco.halle:display`): Überblick, Wann, Wer; Stunden/Euro.
3. **Stufe 3** – Vorhersage „schon gebucht + Nachlauf“, Hinweis in Platz buchen, „Meine Hallensaison“.

## Rechnen (Stufe 2)

- Server: `modules/tco/server/halle/auswertung.ts` (lesen), `auswertung-regeln.ts` (rein, getestet in `server/test/tco_hallen_auswertung.test.ts`), Route `GET /halle/auswertung?saison=JJJJ`.
- Saison 01.09.–30.04. wie die Belegungsquote (`dashboard/kpi.ts → hallenSaison`). „Vorjahr“ = Vorsaison bis zum gleichen Tag nach Saisonbeginn.
- Hallenbuchungen = Buchungen, die nicht auf einem Freiplatz liegen. Arten wie die Hallendiagramme: Jugendtraining über den Kunden (`JUGEND_KUNDE`), Status 3 Abo, 1/5 Einzel, 2 storniert, 4 entfallen. Feste Belegungen (Training, Schnupper, Veranstaltung) zählen als „Training/Veranstaltung“, je belegtem Hallenplatz, ohne abgesagte Termine.
- Jede Platzstunde zählt nur einmal (`einmalZaehlen`): Buchungen zählen voll, feste Belegungen nur für die Zeit, die auf ihrem Hallenplatz nicht schon gebucht ist. Hintergrund: Jugendtraining war bis 2025/26 als EP3-Buchung des Benutzers „Jugendtraining“ erfasst und ist heute zusätzlich als feste Belegung hinterlegt – sonst doppelt gezählt. Die Stunden bleiben dabei „Jugendtraining“, damit der Vorjahresvergleich passt.
- Jugendtraining hat keinen Betrag, ist kein Bucher (nicht in Rangliste, aktiven Bucher, Neu/Fehlen, Konzentration, Storno-Quote) und erscheint als eigene Gruppe ohne Bucher.
- Auslastung = belegte Platzminuten / buchbare Platzminuten (Wochentage und Buchungszeiten der aktiven Hallenplätze), je Wochentag und Stunde und gesamt.
- Betrag = `bookings.preis`, sonst Summe aus `halle_preisteile`; Jugendtraining 0.
- **Abo-Betrag (behoben 23.12.2026):** Der Abo-Preis gilt einmal für die ganze Serie, steht aber an jedem Termin. Er wird deshalb durch die Zahl der nicht stornierten Termine der Serie geteilt (vorher zählte er je Termin voll, der Umsatz war um ein Vielfaches zu hoch). Abo zum festen Betrag: der Einzelpreis am Termin; Abo mit Einzelabrechnung: der Einzelpreis aus `halle_preisteile` (0, bis der Job gelaufen ist). Test `server/test/tco_hallen_auswertung_abo.test.ts`.
- Vorlauf = Spieltag − Tag der Buchung (`erstellt_um` in Europe/Berlin, sonst `erstellt`), nur Einzel. Verteilung (`vorlaufVerteilung`) für die Saison und je Heatmap-Feld; das Diagramm folgt dem angeklickten Feld.
- Namen nur mit `tco.werte:einzeln`, sonst „Bucher n“; Liste der 25 aktivsten. „Fehlen“ = Vorsaison ≥ 10 Std, diese Saison noch keine Buchung.
- **Bucher je Heatmap-Feld (29.12.2026):** `HbZelle.bucher` – je Bucher und Art Stunden, Betrag (anteilig nach Minuten im Feld) und Zahl der Tage, nur bis heute, ohne storniert/entfallen; die Summe ergibt die Stunden des Felds. Ohne `tco.werte:einzeln` steht die Nummer aus der Rangliste (`Bucher n`, auch jenseits der 25 gezeigten), feste Belegungen dann nur als Art statt mit ihrer Bezeichnung. Anzeige: `FeldBucher` in `HallenAuswertung.tsx` (folgt Art-Filter und Stunden/Euro).
- Hinweise aus festen Regeln (≥ 90 %, < 15 %, ±5 % zum Vorjahr, Storno +2 Punkte).
- Oberfläche: `modules/tco/web/halle/HallenAuswertung.tsx` mit den Kernbausteinen `Heatmap`, `Saeulen`, `KpiTile`.

## Vorhersage und Hinweise (Stufe 3)

- `vorhersagen()` in `auswertung-regeln.ts`: für die nächsten 8 Wochen (nur bis Saisonende) je Woche „schon gebucht“ (alles außer Einzel, Einzel nur mit Buchungstag ≤ heute) + Nachlauf. Nachlauf je Vorsaison = Einzelstunden der gleichen Saisonwoche, die weniger als `tage` Tage vor deren Montag gebucht wurden (ohne Buchungstag = spät). Erwartet = gebucht + Mittel; Spanne ±1,28 σ (ab 3 Vorsaisons), bei 2 Vorsaisons deren Bereich +20 %. Sicherheit: hoch (≤ 7 Tage und ≥ 3 Vorsaisons), mittel (≤ 21 Tage), sonst gering.
- Mindestens 2 Vorsaisons mit Einzelbuchungen (`MIN_VORSAISONS`), sonst `zuWenig` und nur „schon gebucht“ + Vorjahr. Gelesen werden bis zu 3 Vorsaisons. Nur in der laufenden Saison; nur Stunden (kein Euro).
- Platz buchen: `GET /platz/tag` liefert `volltipps` – Zellen der Heatmap der laufenden Saison mit Auslastung ≥ 85 % und bekanntem Vorlauf (`vollHinweise`), gefiltert auf den Wochentag, nur für heute und später; einmal am Tag gerechnet (`platzHinweise`, Cache im Prozess). Text über `volltippText` (Nachbarstunden zusammengefasst).
- `GET /platz/hallensaison` (`meineHallensaison`): eigene Stunden, Buchungen, häufigste Zeit der laufenden Saison – nur Buchungen des angemeldeten Mitglieds (Benutzer oder EP3-Kundenname).
