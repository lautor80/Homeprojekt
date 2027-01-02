# Versionen des Portals

> Automatisch erzeugt aus der Git-Historie von `main` mit `node scripts/versionen.mjs` – nicht von Hand ändern.

Eine Version je Kalenderwoche seit dem Start am 07.11.2026: **0.1** ist die Startwoche, jede weitere Woche zählt eins hoch.
Je Version stehen alle in `main` übernommenen Pull Requests (und frühe Änderungen ohne PR), gruppiert nach Modul und Art.
Im Portal: Benutzermenü → *Version …* zeigt dieselbe Übersicht samt neuer Apps.

| Version | Zeitraum | Kalenderwoche | Änderungen | davon Fehlerbehebungen | neue Apps |
| --- | --- | --- | ---: | ---: | ---: |
| [0.9](#version-09-in-arbeit) (in Arbeit) | 28.12.2026 – 02.01.2027 | KW 53 | 76 | 16 | 0 |
| [0.8](#version-08) | 21.12.2026 – 27.12.2026 | KW 52 | 147 | 19 | 7 |
| [0.7](#version-07) | 14.12.2026 – 20.12.2026 | KW 51 | 163 | 13 | 16 |
| [0.6](#version-06) | 07.12.2026 – 13.12.2026 | KW 50 | 175 | 13 | 10 |
| [0.5](#version-05) | 30.11.2026 – 06.12.2026 | KW 49 | 75 | 29 | 11 |
| [0.4](#version-04) | 23.11.2026 – 29.11.2026 | KW 48 | 66 | 23 | 8 |
| [0.3](#version-03) | 16.11.2026 – 22.11.2026 | KW 47 | 81 | 13 | 21 |
| [0.2](#version-02) | 09.11.2026 – 15.11.2026 | KW 46 | 306 | 40 | 25 |
| [0.1](#version-01) | 07.11.2026 – 08.11.2026 | KW 45 | 93 | 2 | 29 |

## Version 0.9 (in Arbeit)

28.12.2026 – 02.01.2027 · KW 53 · 76 Änderungen

Schwerpunkte: TC Oberthal 66 · Euroflex 6 · Vermietung 2 · Portalbasis 2

### TC Oberthal

**Neu und geändert**

- 28.12.2026 [#1062](https://github.com/lautor80/Homeprojekt/pull/1062) SumUp-Gebühr: Thekenauszahlung nachträglich korrigierbar, Rückfrage bei zu hoher Gebühr
- 28.12.2026 [#1063](https://github.com/lautor80/Homeprojekt/pull/1063) Automatische Zuordnung: Stunden am Handy tiefer eingerückt als die Person
- 28.12.2026 [#1065](https://github.com/lautor80/Homeprojekt/pull/1065) Mahnwesen: „Bitte zum Jahresabschluss“ an alle Personen mit offenen Rechnungen
- 28.12.2026 [#1066](https://github.com/lautor80/Homeprojekt/pull/1066) feat(fi): Alte Lastschrifteinzüge belegen – Protokoll je Einzug aus den FI-Buchungen
- 28.12.2026 [#1067](https://github.com/lautor80/Homeprojekt/pull/1067) feat(jugend): QR-Code zum Überweisen in der Abrechnung Jugendtraining
- 28.12.2026 [#1070](https://github.com/lautor80/Homeprojekt/pull/1070) feat(fi): Auslagenzettel per KI in die manuelle Buchung übernehmen
- 28.12.2026 [#1074](https://github.com/lautor80/Homeprojekt/pull/1074) feat(fi): Kassenaufstellung im Vereinslayout nach dem Buchen aus Zetteln, als Seite 1 des Paperless-Dokuments
- 28.12.2026 [#1075](https://github.com/lautor80/Homeprojekt/pull/1075) feat(tour): Gegnerprofil mit Stärken, Schwächen, Ergebnissen und direktem Vergleich; Teilnehmerliste und Formkurve
- 29.12.2026 [#1076](https://github.com/lautor80/Homeprojekt/pull/1076) feat(tco): Club-Tour mit Spielformen im Training, geeichter Taktik-Bewertung und Spielen zwei Tage lang zum Ansehen
- 29.12.2026 [#1078](https://github.com/lautor80/Homeprojekt/pull/1078) feat(halle): Hallenauswertung zeigt je Wochentag und Uhrzeit, wer die Stunden gebucht hat
- 29.12.2026 [#1079](https://github.com/lautor80/Homeprojekt/pull/1079) feat(tour): Matchpläne ausgeglichen, Tipp zum Matchplan, Turniernamen nach ATP-Vorbild
- 29.12.2026 [#1081](https://github.com/lautor80/Homeprojekt/pull/1081) Hallenauswertung: Felder mit Saison-Abo zählen in der Auslastung als voll
- 29.12.2026 [#1082](https://github.com/lautor80/Homeprojekt/pull/1082) feat(tour): sechs neue Matchpläne und Taktik vor jedem Spiel mit Tipp zum Gegner änderbar
- 29.12.2026 [#1085](https://github.com/lautor80/Homeprojekt/pull/1085) feat(onlinezahlungen): Zahlungen und Zahlungsauswertung als eine App
- 29.12.2026 [#1087](https://github.com/lautor80/Homeprojekt/pull/1087) feat(kalender): „Nur meine Gruppen“ für alle Mitglieder
- 30.12.2026 [#1088](https://github.com/lautor80/Homeprojekt/pull/1088) SumUp-Auszahlung: gebuchtes Verrechnungskonto ausgleichen
- 30.12.2026 [#1094](https://github.com/lautor80/Homeprojekt/pull/1094) feat(fi): „Aus Zetteln übernehmen“ als Clubhausabrechnung nach eigenem Prompt
- 31.12.2026 [#1095](https://github.com/lautor80/Homeprojekt/pull/1095) FI-Belege: Online-Zahlungen je Rechnung über 1360 ein- und ausbuchen
- 31.12.2026 [#1096](https://github.com/lautor80/Homeprojekt/pull/1096) feat(fi): Kartenzahlungen am Kartenleser über 1360, zählen am Zahltag
- 31.12.2026 [#1097](https://github.com/lautor80/Homeprojekt/pull/1097) Auswertungen: Konto 1360 Geldtransit zählt zu den Geldkonten
- 31.12.2026 [#1099](https://github.com/lautor80/Homeprojekt/pull/1099) Clubhaus: Einzahlungen in der Vereinsübersicht nach FI, Hinweis auf falschen Vortrag
- 31.12.2026 [#1100](https://github.com/lautor80/Homeprojekt/pull/1100) Zahlungslauf: Neue Überweisung, Zahlung durch Verein, Beleg mit KI lesen
- 31.12.2026 [#1101](https://github.com/lautor80/Homeprojekt/pull/1101) feat(clubhaus): Paperless-Datum der Clubhausabrechnung ist der letzte Tag des Monats
- 31.12.2026 [#1103](https://github.com/lautor80/Homeprojekt/pull/1103) feat(clubhaus): Neue Ansicht mit „Neu berechnen“ und direkt aufrufbaren Paperless-Belegen
- 31.12.2026 [#1105](https://github.com/lautor80/Homeprojekt/pull/1105) Saldo Konten: Rechnungen nach Fälligkeit, Ausblick auf die nächsten zwei Monate
- 31.12.2026 [#1106](https://github.com/lautor80/Homeprojekt/pull/1106) feat(tco): Rundschreiben überspringt unzustellbare Adressen
- 31.12.2026 [#1108](https://github.com/lautor80/Homeprojekt/pull/1108) Rechnungen gehen auch an als unzustellbar vermerkte Adressen
- 31.12.2026 [#1109](https://github.com/lautor80/Homeprojekt/pull/1109) feat(finanz): Vorschau der nächsten zwölf Monate aus den letzten beiden Jahren
- 31.12.2026 [#1110](https://github.com/lautor80/Homeprojekt/pull/1110) FI-Belege: T-Konto im Dialog „Belege zu Buchung“
- 31.12.2026 [#1111](https://github.com/lautor80/Homeprojekt/pull/1111) feat(onlinezahlungen): Kontakt der Person sehen, ändern und per WhatsApp oder E-Mail anschreiben
- 31.12.2026 [#1112](https://github.com/lautor80/Homeprojekt/pull/1112) FI-Belege: fotografierte Sparkassen-Auszüge (Konto 1210) lesen und zuordnen
- 31.12.2026 [#1113](https://github.com/lautor80/Homeprojekt/pull/1113) feat(clubhaus): Gebuchte Getränkebelege ohne ausgelesene Positionen im Einkauf anzeigen
- 31.12.2026 [#1114](https://github.com/lautor80/Homeprojekt/pull/1114) feat(kalender): gemeldete Spieler sehen ihre Medenspiele ohne Gruppe
- 31.12.2026 [#1115](https://github.com/lautor80/Homeprojekt/pull/1115) Club-Tour: Push, sobald der nächste Gegner feststeht (abschaltbar)
- 31.12.2026 [#1116](https://github.com/lautor80/Homeprojekt/pull/1116) FI-Belege: Kontoauszüge auch aus „Bankumsätze buchen“ öffnen
- 31.12.2026 [#1117](https://github.com/lautor80/Homeprojekt/pull/1117) FI-Belege: offene Zeilen aus Kontoauszügen mit Buchungsvorschlag buchen
- 01.01.2027 [#1119](https://github.com/lautor80/Homeprojekt/pull/1119) feat(fi): Übersicht der Kontoauszüge nach Konten unterteilt
- 01.01.2027 [#1121](https://github.com/lautor80/Homeprojekt/pull/1121) Club-Tour: QR-Code in der Halle mit Aushang
- 01.01.2027 [#1122](https://github.com/lautor80/Homeprojekt/pull/1122) Kontoauszug als Beleg für Abschluss und Darlehensraten, Filter unter Fehlende Belege
- 01.01.2027 [#1124](https://github.com/lautor80/Homeprojekt/pull/1124) Club-Tour: Aushang am Handy drucken und verschicken
- 01.01.2027 [#1125](https://github.com/lautor80/Homeprojekt/pull/1125) Zahlungslauf: Liste „Offene Rechnungen“ mit Merkposten für Lastschriften
- 01.01.2027 [#1126](https://github.com/lautor80/Homeprojekt/pull/1126) Benutzerverwaltung: Aktivität je Benutzer (Buchungen, Gutscheine, Rechnungen)
- 01.01.2027 [#1127](https://github.com/lautor80/Homeprojekt/pull/1127) feat(tco/fi): fotografierte Auszüge der Bank 1 Saar lesen, Fotos direkt ablegen
- 01.01.2027 [#1128](https://github.com/lautor80/Homeprojekt/pull/1128) Offene Rechnungen: Kontoauszüge ausblenden, Entscheidung auch bei gebuchtem Beleg
- 02.01.2027 [#1132](https://github.com/lautor80/Homeprojekt/pull/1132) Club-Tour: Punkt per QR-Code bis 2 Stunden nach der Hallenstunde
- 02.01.2027 [#1134](https://github.com/lautor80/Homeprojekt/pull/1134) Ferienstunde im Jugendtraining: 0 € für Trainingskinder, Rechnung mit Hinweis
- 02.01.2027 [#1135](https://github.com/lautor80/Homeprojekt/pull/1135) Zählerstände: Versorgungsverträge wie in der Vermietung, Hochrechnung als Balken
- 02.01.2027 [#1136](https://github.com/lautor80/Homeprojekt/pull/1136) nuLiga-Austrittslauf: offene Person selbst verlassen, Anleitung bei Unterbrechung
- 02.01.2027 [#1138](https://github.com/lautor80/Homeprojekt/pull/1138) Vereinsübersicht: Kachel Forderungen zeigt den aktuellen Stand (Guthaben der Wirtin)
- 02.01.2027 [#1139](https://github.com/lautor80/Homeprojekt/pull/1139) Hallenschlüssel: An Rückgabe erinnern
- 02.01.2027 [#1141](https://github.com/lautor80/Homeprojekt/pull/1141) feat(clubhaus): Jahr der Forderungsliste in der Auswertung wählbar

**Fehlerbehebung**

- 28.12.2026 [#1064](https://github.com/lautor80/Homeprojekt/pull/1064) fix(fi): Kontoauszug, Kassensturz und Schlüsselbeleg in Paperless sofort als zugeordnet (SAP = true)
- 28.12.2026 [#1068](https://github.com/lautor80/Homeprojekt/pull/1068) fix(fi): Rechnung einer Vorkasse/Online-Zahlung automatisch als Beleg der Buchung
- 28.12.2026 [#1069](https://github.com/lautor80/Homeprojekt/pull/1069) fix(mahnwesen): Bitte zum Jahresabschluss verwendet den vorhandenen Rechnungslink
- 28.12.2026 [#1071](https://github.com/lautor80/Homeprojekt/pull/1071) fix(fi): Alte Einzüge legen das Protokoll in Paperless mit Dokumenttyp „Lastschriften“ ab
- 28.12.2026 [#1072](https://github.com/lautor80/Homeprojekt/pull/1072) fix(fi): Bankumsätze nur einmal buchen, Knopf nach dem Buchen weg
- 29.12.2026 [#1083](https://github.com/lautor80/Homeprojekt/pull/1083) fix(zahlungen): Klärungsfälle nicht als zugeordnet zeigen, Nachbartage nicht doppelt zählen
- 30.12.2026 [#1089](https://github.com/lautor80/Homeprojekt/pull/1089) fix(fi): SumUp-Ausgleich nie auf Hallenmiete, Rechnungs-PDFs an die Auszahlung
- 30.12.2026 [#1092](https://github.com/lautor80/Homeprojekt/pull/1092) fix(zahlung): Weg des Geldes zeigt sofort gebuchte Zahlungen in FI vor dem Vereinskonto
- 31.12.2026 [#1098](https://github.com/lautor80/Homeprojekt/pull/1098) fix(fi): Clubhausabrechnung erneut lesen, ohne dass alles doppelt gilt; FI-Belegnummer statt interner Nummer
- 31.12.2026 [#1102](https://github.com/lautor80/Homeprojekt/pull/1102) fix(halle): Kachel „Rechnungen verwalten“ zeigt nur Stunden bis heute
- 31.12.2026 [#1118](https://github.com/lautor80/Homeprojekt/pull/1118) fix(fi): Kontoauszug über ein ganzes Jahr – Zeilen bekommen das Jahr aus dem Auszugszeitraum
- 01.01.2027 [#1120](https://github.com/lautor80/Homeprojekt/pull/1120) fix(fi): Kontoauszug mit Wertstellung „30.02.“ ablegen – es gilt der Buchungstag
- 01.01.2027 [#1123](https://github.com/lautor80/Homeprojekt/pull/1123) fix(fi): Jahreswechsel – überholter Endbestand verdrängt die Buchungen nicht mehr
- 01.01.2027 [#1131](https://github.com/lautor80/Homeprojekt/pull/1131) fix(clubhaus): Vortrag aus dem Vorjahr im Diagramm und beim ersten Berechnen des Jahres
- 02.01.2027 [#1133](https://github.com/lautor80/Homeprojekt/pull/1133) fix(handy): Auswahllisten passen ins Bild, Abbrechen über der Tastatur und wirksam

### Euroflex

**Neu und geändert**

- 29.12.2026 [#1084](https://github.com/lautor80/Homeprojekt/pull/1084) feat(euroflex): Auftrag mit mehreren LKW, Haken „Rechnung da“ je Unternehmer
- 29.12.2026 [#1086](https://github.com/lautor80/Homeprojekt/pull/1086) Euroflex: Aufträge nach Monat filtern, Posteingang nach Absender suchen und je Postfach eingrenzen
- 30.12.2026 [#1090](https://github.com/lautor80/Homeprojekt/pull/1090) docs(euroflex): Handbuch und Unterlagen auf den Stand vom 30.12. bringen
- 30.12.2026 [#1093](https://github.com/lautor80/Homeprojekt/pull/1093) docs(euroflex): Handbuchkapitel „Portal aktualisieren (Portainer)“ mit Bildern (#1091)
- 31.12.2026 [#1104](https://github.com/lautor80/Homeprojekt/pull/1104) Euroflex: Frachtführer am Lade- und Entladetag um 11:30 an ein Update erinnern
- 31.12.2026 [#1107](https://github.com/lautor80/Homeprojekt/pull/1107) Euroflex: Frachtführer antworten per Link oder Formular auf die Erinnerung

### Vermietung

**Neu und geändert**

- 02.01.2027 [#1137](https://github.com/lautor80/Homeprojekt/pull/1137) feat(zaehler): Vermietung mit Ableseintervall, Zähler- und Jahresvergleich; Verein mit mehreren Zählerfotos auf einmal
- 02.01.2027 [#1140](https://github.com/lautor80/Homeprojekt/pull/1140) feat(miete): Zählertabellen mit Ø je Tag seit Vorablesung

### Portalbasis

**Neu und geändert**

- 29.12.2026 [#1080](https://github.com/lautor80/Homeprojekt/pull/1080) feat(sicherung): Euroflex samt Einstellungen, Zugängen und Benutzern aus der Nextcloud in ein eigenes Portal übernehmen

**Fehlerbehebung**

- 01.01.2027 [#1130](https://github.com/lautor80/Homeprojekt/pull/1130) fix(pdf): Vorschau ohne Miniaturansicht und in voller Breite des Rahmens

## Version 0.8

21.12.2026 – 27.12.2026 · KW 52 · 147 Änderungen

Schwerpunkte: TC Oberthal 86 · Euroflex 7 · Vermietung 18 · Portalbasis 36

**Neue Apps:** Zahlungslauf (`/tco/zahlungslauf`, [#936](https://github.com/lautor80/Homeprojekt/pull/936)) · Sicherheit (`/admin/sicherheit`, [#940](https://github.com/lautor80/Homeprojekt/pull/940)) · Bilder hochladen (`/tco/bilder`, [#968](https://github.com/lautor80/Homeprojekt/pull/968)) · Tennissimulator (`/tco/tennis`, [#993](https://github.com/lautor80/Homeprojekt/pull/993)) · Club-Tour (`/tco/tour`, [#993](https://github.com/lautor80/Homeprojekt/pull/993)) · Doppel-Check (`/tco/doppel-check`, [#994](https://github.com/lautor80/Homeprojekt/pull/994)) · Meine Wohnung (`/miete/meine-wohnung`, [#1013](https://github.com/lautor80/Homeprojekt/pull/1013))

### TC Oberthal

**Neu und geändert**

- 21.12.2026 [#902](https://github.com/lautor80/Homeprojekt/pull/902) Hallen-Abos: Abrechnung am Abo wählen, stille Reservierung, Stunden-Dialog mit Kommentaren und Verlauf
- 21.12.2026 [#906](https://github.com/lautor80/Homeprojekt/pull/906) Saisonplan: Freigabe zurücknehmen – auf Reservierung umstellen oder löschen
- 21.12.2026 [#909](https://github.com/lautor80/Homeprojekt/pull/909) Saisonplan/Abo-Bewerbung: Darkmode-Farben und Handy-Ansicht
- 21.12.2026 [#910](https://github.com/lautor80/Homeprojekt/pull/910) Kassensturz mit Zählhilfe für die Vereinskasse (Konto 1000)
- 21.12.2026 [#911](https://github.com/lautor80/Homeprojekt/pull/911) FI-Belege: Handy-Ansicht mit Karten je Tag, Scannen im Belegdialog
- 21.12.2026 [#912](https://github.com/lautor80/Homeprojekt/pull/912) Kassensturz: letzte Zählung vorschlagen, Protokoll-PDF in Paperless, Kassenprüfung
- 21.12.2026 [#915](https://github.com/lautor80/Homeprojekt/pull/915) FI-Belege: Hinweis „Gezählt“ in der Tageszeile, wenn zum Tag schon ein Kassensturz existiert
- 21.12.2026 [#916](https://github.com/lautor80/Homeprojekt/pull/916) Kassensturz korrigieren: nur mit Begründung, neue Fassung und neue Paperless-Version
- 21.12.2026 [#921](https://github.com/lautor80/Homeprojekt/pull/921) Startseite: Mitglieder sehen ihre nächsten 5 Termine statt des Arbeitsvorrats
- 21.12.2026 [#922](https://github.com/lautor80/Homeprojekt/pull/922) Vorstand: Erinnerung zwei Tage vor der Sitzung (Protokoll signieren, Themen eintragen)
- 22.12.2026 [#936](https://github.com/lautor80/Homeprojekt/pull/936) Zahlungslauf mit Freigabe: SEPA-Überweisung, Vier-Augen-Prinzip, Pauschalen-Warnung
- 22.12.2026 [#938](https://github.com/lautor80/Homeprojekt/pull/938) E-Rechnungen im Dokumenteneingang und als Quelle im Zahlungslauf
- 22.12.2026 [#942](https://github.com/lautor80/Homeprojekt/pull/942) Trainer: Gutschrift optional und Jahreserklärung zur Pauschale
- 22.12.2026 [#943](https://github.com/lautor80/Homeprojekt/pull/943) Jugendtraining → Trainer: Spalte Pauschale je Jahr (bezahlt + offene Zahlungsläufe gegen die Grenze)
- 22.12.2026 [#944](https://github.com/lautor80/Homeprojekt/pull/944) Portal duzt überall: Oberfläche, E-Mails, Meldungen und Anleitungen auf du
- 22.12.2026 [#945](https://github.com/lautor80/Homeprojekt/pull/945) Bankimport: camt.052/.053 und MT940 lesen
- 22.12.2026 [#946](https://github.com/lautor80/Homeprojekt/pull/946) Rundschreiben: Aushang mit Anmeldeliste als PDF
- 22.12.2026 [#948](https://github.com/lautor80/Homeprojekt/pull/948) Rundschreiben-Aushang: E-Mail wie gesendet drucken (eigenes HTML mit Bildern)
- 22.12.2026 [#949](https://github.com/lautor80/Homeprojekt/pull/949) Bankabruf per FinTS: Umsätze, PDF-Auszüge und „An Bank senden“
- 22.12.2026 [#951](https://github.com/lautor80/Homeprojekt/pull/951) Aushang nur mit dem Mail-HTML, größere Anmeldeliste; Papierliste übertragen im Vereinskalender
- 22.12.2026 [#952](https://github.com/lautor80/Homeprojekt/pull/952) Spielberichte: Ergebnis-Korrektur aus nuLiga auch nach der Hallenabrechnung
- 22.12.2026 [#955](https://github.com/lautor80/Homeprojekt/pull/955) FI Bankimport: sichere Zahlungseingänge automatisch buchen (Probelauf, Kontrollliste)
- 22.12.2026 [#957](https://github.com/lautor80/Homeprojekt/pull/957) Handy: Tabellenkarten wieder lesbar, Reiter und Knopfleisten passen (Durchsicht aller Apps)
- 22.12.2026 [#958](https://github.com/lautor80/Homeprojekt/pull/958) Veröffentlichen: Jahr als Schlagwort an WordPress senden
- 22.12.2026 [#959](https://github.com/lautor80/Homeprojekt/pull/959) Veröffentlichen: Aufbau der neuen Homepage, Kategorien aus WordPress mit Zuordnung
- 22.12.2026 [#960](https://github.com/lautor80/Homeprojekt/pull/960) Vorstandssitzung: linke Seite lässt sich ausblenden
- 23.12.2026 [#961](https://github.com/lautor80/Homeprojekt/pull/961) Ideenbox: eigene Ideen ändern und löschen, bis der Vorstand reagiert
- 23.12.2026 [#963](https://github.com/lautor80/Homeprojekt/pull/963) Hallenauswertung: Abo-Preis je Serie nur einmal zählen
- 23.12.2026 [#965](https://github.com/lautor80/Homeprojekt/pull/965) Platz buchen: freie Hallenstunden anbieten lassen (Opt-in) und Preisklasse für schwache Zeiten
- 23.12.2026 [#967](https://github.com/lautor80/Homeprojekt/pull/967) FI-Belege: neue Belege automatisch zur gebuchten Zahlung zuordnen (Probelauf)
- 23.12.2026 [#968](https://github.com/lautor80/Homeprojekt/pull/968) Bilder zu Veranstaltungen: Immich-Album je Event, App „Bilder hochladen“, Fotoauswahl beim Veröffentlichen
- 23.12.2026 [#972](https://github.com/lautor80/Homeprojekt/pull/972) Foto-Einwilligung nachholen, Bilder einer Person finden und unkenntlich machen, Beiträge auf 1080 Pixel
- 23.12.2026 [#975](https://github.com/lautor80/Homeprojekt/pull/975) feat: Nach dem Austritt Kontakt- und Bankdaten entfernen, Datensatz sperren, nach der Frist anonymisieren
- 23.12.2026 [#976](https://github.com/lautor80/Homeprojekt/pull/976) Vorstandsamt gibt Portalrollen, Checkliste Vorstandswechsel
- 23.12.2026 [#977](https://github.com/lautor80/Homeprojekt/pull/977) FI-Belege: neue Ansicht zum Umschalten
- 24.12.2026 [#978](https://github.com/lautor80/Homeprojekt/pull/978) WhatsApp: am Rechner direkt die App öffnen, Browser als Ausweichweg
- 24.12.2026 [#980](https://github.com/lautor80/Homeprojekt/pull/980) feat(tco/fi): Liste rollt unabhängig vom Seitenbereich, Belegnummer öffnet Paperless
- 24.12.2026 [#987](https://github.com/lautor80/Homeprojekt/pull/987) feat(tco/fi): mehrere Gegenkonten als Unterzeilen mit Teilbetrag (neue Ansicht)
- 24.12.2026 [#988](https://github.com/lautor80/Homeprojekt/pull/988) feat(tco/fi): Kontoauszüge beim Hineinziehen erkennen, in Paperless ablegen und den Buchungen zuordnen
- 24.12.2026 [#989](https://github.com/lautor80/Homeprojekt/pull/989) Clubhaus: neue Ansicht mit Monat, Geldeingang (SumUp) und Einkauf, umschaltbar
- 24.12.2026 [#990](https://github.com/lautor80/Homeprojekt/pull/990) feat(tco/clubhaus): Kartenzahlungen zählen erst mit der Auszahlung von SumUp
- 24.12.2026 [#992](https://github.com/lautor80/Homeprojekt/pull/992) feat(fi): Kein Beleg nötig – Grund gesammelt für mehrere Buchungen zuweisen
- 25.12.2026 [#993](https://github.com/lautor80/Homeprojekt/pull/993) feat(tco): Tennissimulator und Club-Tour
- 25.12.2026 [#994](https://github.com/lautor80/Homeprojekt/pull/994) Doppel-Check: bisherige Doppel des Gegners für Mannschaftsführer
- 25.12.2026 [#995](https://github.com/lautor80/Homeprojekt/pull/995) feat(tco): Club-Tour Teil 2 – Matchplan live, echtes Tennis, Trainer, Outfits
- 25.12.2026 [#996](https://github.com/lautor80/Homeprojekt/pull/996) feat(tco): Club-Tour – eine App mit Training, Spielerinnen, flüssigere Vorschau, dunkle Ansicht
- 25.12.2026 [#1002](https://github.com/lautor80/Homeprojekt/pull/1002) feat(platz): Trainingsplaner – Wochenplan mit Zeiträumen, Trainern und Ferienfreigabe
- 25.12.2026 [#1007](https://github.com/lautor80/Homeprojekt/pull/1007) feat(tco): Club-Tour – ein Profil in „Mein Spieler“, zehn Coaches
- 25.12.2026 [#1010](https://github.com/lautor80/Homeprojekt/pull/1010) feat(tco): Kassenprüfer als eigene Gruppe mit eigenen Portalrollen, getrennt vom Vorstand
- 25.12.2026 [#1011](https://github.com/lautor80/Homeprojekt/pull/1011) feat(tco): Portalrollen je Mitgliedergruppe, mehrere Ämter je Person
- 25.12.2026 [#1014](https://github.com/lautor80/Homeprojekt/pull/1014) feat(platz): Trainings und Serien ins Folgejahr weiterrollen
- 25.12.2026 [#1015](https://github.com/lautor80/Homeprojekt/pull/1015) feat(tco): Club-Tour – Vereinskollektion, Sammeltassen, Schwerpunkt im Training, Schwierigkeitsgrade, Anleitung
- 25.12.2026 [#1017](https://github.com/lautor80/Homeprojekt/pull/1017) feat(tco): Club-Tour – Forderungsspiele, echte Aufnahmen für Schlag und Aufsprung
- 26.12.2026 [#1028](https://github.com/lautor80/Homeprojekt/pull/1028) feat(platzverwaltung): Feste Zeit anlegen – ein Dialog für Training, Sperrzeit, Mannschaft und Mitglied
- 26.12.2026 [#1031](https://github.com/lautor80/Homeprojekt/pull/1031) feat(platz): Einzelbuchungen einer Woche im Wochenplan einblenden
- 26.12.2026 [#1032](https://github.com/lautor80/Homeprojekt/pull/1032) Hallenabrechnung heißt „Rechnungen verwalten“
- 26.12.2026 [#1035](https://github.com/lautor80/Homeprojekt/pull/1035) Rechnungen verwalten: neue Ansicht zum Umschalten
- 27.12.2026 [#1037](https://github.com/lautor80/Homeprojekt/pull/1037) feat(tco): LSVS-Bestandsmeldung – die 8 Schritte im LSVSnet in App und Handbuch
- 27.12.2026 [#1038](https://github.com/lautor80/Homeprojekt/pull/1038) LSVS-Bestandsmeldung: Link ins LSVSnet und Bestätigung des LSVS am Lauf ablegen
- 27.12.2026 [#1039](https://github.com/lautor80/Homeprojekt/pull/1039) Förderschreiben als PDF im TCO-Layout (Textbausteine), Word im selben Layout, Vereinsunterlagen
- 27.12.2026 [#1041](https://github.com/lautor80/Homeprojekt/pull/1041) Online-Zahlung: bezahlt, aber nicht gebucht – das Portal bucht selbst nach
- 27.12.2026 [#1042](https://github.com/lautor80/Homeprojekt/pull/1042) Online-Zahlung: Vorkasse für alle im Zeitraum, Sofortzahlung als Option, Einstellungen neu gegliedert
- 27.12.2026 [#1043](https://github.com/lautor80/Homeprojekt/pull/1043) Hallenschlüssel: Inhaber ändern
- 27.12.2026 [#1044](https://github.com/lautor80/Homeprojekt/pull/1044) feat(tco/halle): Suche nach Name oder Rechnungsnummer unabhängig vom Status
- 27.12.2026 [#1046](https://github.com/lautor80/Homeprojekt/pull/1046) Gutscheine: Käufer in der Liste
- 27.12.2026 [#1047](https://github.com/lautor80/Homeprojekt/pull/1047) Gutscheine sofort Erlös auf 8003, SumUp-Erstattung aufs Ursprungskonto
- 27.12.2026 [#1048](https://github.com/lautor80/Homeprojekt/pull/1048) Gutscheine: Fortschritt je Zeile und Filter nach Status
- 27.12.2026 [#1050](https://github.com/lautor80/Homeprojekt/pull/1050) Gutscheine: E-Mails an den Käufer nach Bestellung und Zahlungseingang
- 27.12.2026 [#1051](https://github.com/lautor80/Homeprojekt/pull/1051) Platz buchen: echte Warteliste für Halle und Freiplätze
- 27.12.2026 [#1052](https://github.com/lautor80/Homeprojekt/pull/1052) Handbuch: zeitlicher Ablauf von Gutschein, Vorkasse und Hallenbuchung
- 27.12.2026 [#1053](https://github.com/lautor80/Homeprojekt/pull/1053) Platzverwaltung: beendete Vorabreservierungen nicht mehr anzeigen
- 27.12.2026 [#1054](https://github.com/lautor80/Homeprojekt/pull/1054) Kontoblätter als PDF in FI-Belegen und Kassenprüfung
- 27.12.2026 [#1055](https://github.com/lautor80/Homeprojekt/pull/1055) Vorkasse: Zahlung nach abgelehntem Versuch übernehmen, Listen in Zahlungen und Buchung
- 27.12.2026 [#1056](https://github.com/lautor80/Homeprojekt/pull/1056) FI-Belege: Kontierung ändern und Filter „Kontierung unvollständig“
- 27.12.2026 [#1058](https://github.com/lautor80/Homeprojekt/pull/1058) Aufstellung Konten, Kasse und Darlehen zum Gewinn in Kassenprüfung, Prüfbericht und Jahresabschluss

**Fehlerbehebung**

- 21.12.2026 [#908](https://github.com/lautor80/Homeprojekt/pull/908) fix(fi): Belegvorschlag im Bankimport – offener Beleg mit gleichem Betrag vor Dauerbeleg
- 24.12.2026 [#983](https://github.com/lautor80/Homeprojekt/pull/983) fix(projekte): Aufgabe behält ihren Termin beim Sichern, Stunden ziehen beim Projektwechsel mit
- 24.12.2026 [#991](https://github.com/lautor80/Homeprojekt/pull/991) fix(clubhaus): SumUp-Auszahlungen nachträglich mit dem FI-Beleg verknüpfen
- 25.12.2026 [#1020](https://github.com/lautor80/Homeprojekt/pull/1020) fix(tco): Club-Tour auf dem Handy – Coach verdeckt den Platz nicht mehr, Umkleide unter „Mein Spieler“
- 25.12.2026 [#1021](https://github.com/lautor80/Homeprojekt/pull/1021) fix(tco): Tennis im Hochformat – Kamera steil über dem Platz, gegnerische Hälfte groß genug zum Antippen
- 26.12.2026 [#1033](https://github.com/lautor80/Homeprojekt/pull/1033) fix(tco): Tennis auf dem Handy – nichts liegt mehr über dem Platz
- 26.12.2026 [#1034](https://github.com/lautor80/Homeprojekt/pull/1034) fix(tco): Tennis auf dem Handy – Hinweis „Deine Hälfte antippen“ zeigen
- 27.12.2026 [#1040](https://github.com/lautor80/Homeprojekt/pull/1040) fix(lsvs): Bestätigung öffnet das Dokument, Anlagen-Link ohne doppeltes /api
- 27.12.2026 [#1045](https://github.com/lautor80/Homeprojekt/pull/1045) fix(fi): Belegautomatik – Buchung mit Rechnungsbezug nur zum Beleg dieser Rechnung, „Passt nicht“ zurücknehmen
- 27.12.2026 [#1049](https://github.com/lautor80/Homeprojekt/pull/1049) Vorzeichenfehler in Jahresabschluss, Haushaltsplan und Clubhaus behoben, Prüfung Soll = Haben
- 27.12.2026 [#1059](https://github.com/lautor80/Homeprojekt/pull/1059) Kassenprüfung: Prüfer aus der Gruppe „Kassenprüfer“ wählen, Fehlermeldung nach dem Löschen behoben

### Euroflex

**Neu und geändert**

- 21.12.2026 [#919](https://github.com/lautor80/Homeprojekt/pull/919) Anwenderhandbuch Euroflex: 9 Kapitel bis auf Knopf-Ebene, 68 Bilder mit Testdaten, Hilfe-Knopf und PDF
- 21.12.2026 [#920](https://github.com/lautor80/Homeprojekt/pull/920) Euroflex: Posteingang-Vorschläge in der Auftragsliste bestätigen
- 22.12.2026 [#924](https://github.com/lautor80/Homeprojekt/pull/924) Euroflex: Warnung beim Erstellen einer Sammelrechnung mit verschiedenen Rechnungsempfängern
- 22.12.2026 [#934](https://github.com/lautor80/Homeprojekt/pull/934) Euroflex Posteingang: „Ablage in Paperless“, „E-Mail danach löschen“, „Auftrag ändern“ am Auftrag
- 23.12.2026 [#966](https://github.com/lautor80/Homeprojekt/pull/966) Euroflex Baumansicht: Saldo aus Nettobetrag und Preis der Unternehmer
- 25.12.2026 [#1016](https://github.com/lautor80/Homeprojekt/pull/1016) feat(transport): Auftragsliste grün, wenn bereit zur Rechnung; Eingangsrechnung aus „Versenden…“ an DATEV

**Fehlerbehebung**

- 26.12.2026 [#1029](https://github.com/lautor80/Homeprojekt/pull/1029) fix(transport): fertige Ablage in Paperless schließt nicht mehr die Maske des nächsten Auftrags

### Vermietung

**Neu und geändert**

- 22.12.2026 [#930](https://github.com/lautor80/Homeprojekt/pull/930) Vermietung: Dokumentzugriff je Haus und Haus-Tags in Paperless
- 25.12.2026 [#997](https://github.com/lautor80/Homeprojekt/pull/997) feat(miete): Shelly-Stromzähler je Zähler stündlich auslesen
- 25.12.2026 [#998](https://github.com/lautor80/Homeprojekt/pull/998) feat(miete): Balkonkraftwerk – Anlage ausdrücklich einem Haus zuordnen und umziehen
- 25.12.2026 [#1000](https://github.com/lautor80/Homeprojekt/pull/1000) feat(miete): Zugriff – zur Auswahl nur Benutzer mit der Rolle Mieter
- 25.12.2026 [#1003](https://github.com/lautor80/Homeprojekt/pull/1003) feat(miete): Hochrechnung mit Shelly-Tageswerten fortschreiben
- 25.12.2026 [#1004](https://github.com/lautor80/Homeprojekt/pull/1004) Vermietung: Übersicht für alle Häuser und automatische Mieten (Stufe 1)
- 25.12.2026 [#1005](https://github.com/lautor80/Homeprojekt/pull/1005) Vermietung: wiederkehrende Kosten ohne Zähler (Stufe 2)
- 25.12.2026 [#1006](https://github.com/lautor80/Homeprojekt/pull/1006) feat(miete): Balkonkraftwerk – Erzeugung und Netzbezug zusammen
- 25.12.2026 [#1009](https://github.com/lautor80/Homeprojekt/pull/1009) Vermietung: Belege bestätigen (Stufe 3) und Jahresabrechnung in fünf Schritten (Stufe 4)
- 25.12.2026 [#1012](https://github.com/lautor80/Homeprojekt/pull/1012) feat(miete): Verbrauchsgrafik mit errechneter Kurve, Balken aus Ablesungen und aktualisierter Schätzung
- 25.12.2026 [#1013](https://github.com/lautor80/Homeprojekt/pull/1013) Vermietung: Mieterwechsel (Stufe 5) und „Meine Wohnung“ für Mieter (Stufe 6)
- 25.12.2026 [#1022](https://github.com/lautor80/Homeprojekt/pull/1022) feat(miete): mehrere Zählerfotos auf einmal hochladen und zuordnen
- 25.12.2026 [#1023](https://github.com/lautor80/Homeprojekt/pull/1023) feat(miete): Verbrauchsdiagramm je Zähler in der App Zähler, Ampel gegen den Plan
- 26.12.2026 [#1025](https://github.com/lautor80/Homeprojekt/pull/1025) feat(miete): Shelly – Zählerstand hochrechnen, Verbrauch als Diagramm je Tag, Woche, Monat, Jahr
- 26.12.2026 [#1027](https://github.com/lautor80/Homeprojekt/pull/1027) feat(miete): Haus als Einstieg – eine Seite je Haus, Schalter Balkonkraftwerk

**Fehlerbehebung**

- 21.12.2026 [#903](https://github.com/lautor80/Homeprojekt/pull/903) fix(miete): Diagramme passen aufs Handy (Erzeugung, Netzbezug, Trend)
- 25.12.2026 [#999](https://github.com/lautor80/Homeprojekt/pull/999) fix(miete): Vertragskosten bis zur letzten Ablesung messen, nur den Rest schätzen
- 26.12.2026 [#1030](https://github.com/lautor80/Homeprojekt/pull/1030) fix(miete): Shelly-Verlauf nach Uhrzeit sortiert, Tabelle passt aufs Handy

### Portalbasis

**Neu und geändert**

- 21.12.2026 [#901](https://github.com/lautor80/Homeprojekt/pull/901) Sicherung in die Nextcloud mit Delta-Load (Kopia) als App im Portal, Notfallhandbuch Totalausfall
- 21.12.2026 [#905](https://github.com/lautor80/Homeprojekt/pull/905) docs(architektur): Systemlandschaft als Architekturbild mit Erzeugungsskript
- 21.12.2026 [#907](https://github.com/lautor80/Homeprojekt/pull/907) Sicherung: Einrichten-Dialog zeigt Laufendes und Ergebnis, Verbindungsstatus sichtbar
- 21.12.2026 [#913](https://github.com/lautor80/Homeprojekt/pull/913) docs(architektur): Systemlandschaft mit echten Rechnern, Adressen und Bausteinen
- 21.12.2026 [#914](https://github.com/lautor80/Homeprojekt/pull/914) docs(architektur): Pangolin auf Hetzner vor dem Heimnetz ergänzt
- 21.12.2026 [#917](https://github.com/lautor80/Homeprojekt/pull/917) Paperless: Portal-Benutzer ohne Löschrecht
- 21.12.2026 [#918](https://github.com/lautor80/Homeprojekt/pull/918) MCP-Server fürs Portal, nur lesend (ein Konnektor für Euroflex + TC Oberthal)
- 22.12.2026 [#923](https://github.com/lautor80/Homeprojekt/pull/923) Konzepte vom 21.12.: Euroflex-Rechnungen, TCO Zahlungslauf/E-Rechnung/Pauschalen, Sicherheit und Claude-Zugriff
- 22.12.2026 [#929](https://github.com/lautor80/Homeprojekt/pull/929) MCP: Protokoll jedes Werkzeugaufrufs (Reiter Claude-Zugriff)
- 22.12.2026 [#931](https://github.com/lautor80/Homeprojekt/pull/931) Sichere Cookies und Proxy-Vertrauen standardmäßig an, Ausnahme fürs Heimnetz (HEIMNETZ), ausführliche Doku
- 22.12.2026 [#932](https://github.com/lautor80/Homeprojekt/pull/932) Zwei-Faktor-Pflicht je Rolle (optional, Standard aus) und Weltenwandler im Änderungsbeleg („… im Auftrag von …“)
- 22.12.2026 [#933](https://github.com/lautor80/Homeprojekt/pull/933) MCP: Listen im Server auswerten (offene Aufträge zählen)
- 22.12.2026 [#940](https://github.com/lautor80/Homeprojekt/pull/940) Sicherheit: Anmeldeprotokoll, Sitzungen, Zwei-Faktor-Pflicht, Inaktivität, verschlüsselte Zugangsdaten
- 22.12.2026 [#941](https://github.com/lautor80/Homeprojekt/pull/941) Claude-Zugriff über OAuth mit Freigabe je Funktion und schreibenden MCP-Werkzeugen
- 22.12.2026 [#947](https://github.com/lautor80/Homeprojekt/pull/947) Test Kopia-Sicherung: Delta-Prüfung nicht mehr zufällig rot (kleiner Test-Abzug, 1-MB-Blöcke)
- 22.12.2026 [#950](https://github.com/lautor80/Homeprojekt/pull/950) Projekt-Skills: Matt Pocock, superpowers, example-skills, ui-ux-pro-max (jeweils Auswahl)
- 22.12.2026 [#953](https://github.com/lautor80/Homeprojekt/pull/953) Claude-Zugriff (OAuth): Rechte nachträglich ändern
- 22.12.2026 [#954](https://github.com/lautor80/Homeprojekt/pull/954) docs(landschaft): MCP-Server, Homepage und Instagram im Systemschaubild
- 22.12.2026 [#956](https://github.com/lautor80/Homeprojekt/pull/956) Claude-Zugriff: Administratoren können fremde Zugriffe auch erweitern
- 23.12.2026 [#964](https://github.com/lautor80/Homeprojekt/pull/964) Neues Recht „Claude verbinden“: Mitglieder können Claude nicht mehr verbinden
- 23.12.2026 [#969](https://github.com/lautor80/Homeprojekt/pull/969) Claude-Verbrauch: Kosten von OpenAI mitzählen (Belege auslesen über n8n)
- 23.12.2026 [#970](https://github.com/lautor80/Homeprojekt/pull/970) Vom Portal erzeugte Dokumente nicht mehr zum Auslesen an OpenAI schicken
- 24.12.2026 [#962](https://github.com/lautor80/Homeprojekt/pull/962) docs(landschaft): Homepage-Zugang in Betrieb, automatischer Lauf am Montag
- 24.12.2026 [#979](https://github.com/lautor80/Homeprojekt/pull/979) feat(kiverbrauch): Guthaben für OpenAI und Hinweis auf nicht mitgezählte API-Schlüssel
- 24.12.2026 [#981](https://github.com/lautor80/Homeprojekt/pull/981) feat(kiverbrauch): Claude und OpenAI getrennt mit Guthaben und Reichweite, Diagramm gestapelt, breite Kachel
- 24.12.2026 [#982](https://github.com/lautor80/Homeprojekt/pull/982) feat(kiverbrauch): Karte „KI-Verbrauch“ auf der Startseite mit Guthaben, Reichweite und gestapeltem Diagramm
- 24.12.2026 [#984](https://github.com/lautor80/Homeprojekt/pull/984) docs(tco/clubhaus): Alternativvorschlag als Konzept mit Entscheidungen vom 24.12.2026
- 24.12.2026 [#985](https://github.com/lautor80/Homeprojekt/pull/985) docs(tco/clubhaus): Konzept um Lieferantenrechnungen (Einkauf) und Fachkonzept zu Rechenregel, Monat und Geldeingang ergänzt
- 24.12.2026 [#986](https://github.com/lautor80/Homeprojekt/pull/986) docs(tco/clubhaus): Entscheidungen zum Einkauf (Pfandrückgabe, nur Getränkebelege, Lieferant aus Paperless)
- 25.12.2026 [#1001](https://github.com/lautor80/Homeprojekt/pull/1001) feat(tco): Club-Tour – realistische Figuren aus Modelldateien (MakeHuman, CC0)
- 25.12.2026 [#1018](https://github.com/lautor80/Homeprojekt/pull/1018) feat(zaehler): Zählernummer und Stand aus dem Foto lesen (TCO und Vermietung)
- 27.12.2026 [#1057](https://github.com/lautor80/Homeprojekt/pull/1057) Landschaft-Workflow: bei gleichzeitigem Push erneut versuchen

**Fehlerbehebung**

- 25.12.2026 [#1008](https://github.com/lautor80/Homeprojekt/pull/1008) fix(sicherung): Aufräumen von Kopia bricht die Sicherung nicht mehr ab; Seite sofort sichtbar
- 25.12.2026 [#1019](https://github.com/lautor80/Homeprojekt/pull/1019) fix(zaehler): Zählerfotos nach Test mit echten Fotos sicherer lesen
- 25.12.2026 [#1024](https://github.com/lautor80/Homeprojekt/pull/1024) fix(portal): Fotos und PDFs in der installierten App wieder schließen können
- 26.12.2026 [#1026](https://github.com/lautor80/Homeprojekt/pull/1026) fix(platz): Wochenplan – Training lässt sich auf dem iPhone antippen

## Version 0.7

14.12.2026 – 20.12.2026 · KW 51 · 163 Änderungen

Schwerpunkte: TC Oberthal 126 · Euroflex 2 · Vermietung 17 · WCA Zeitenkontrolle 1 · Portalbasis 17

**Neue Apps:** Mitgliedsanträge (`/tco/mitgliedsantraege`, [#775](https://github.com/lautor80/Homeprojekt/pull/775)) · Zugänge (`/tco/zugaenge`, [#775](https://github.com/lautor80/Homeprojekt/pull/775)) · Meine Turniere (`/tco/meine-turniere`, [#796](https://github.com/lautor80/Homeprojekt/pull/796)) · Meine Umfragen (`/tco/meine-umfragen`, [#798](https://github.com/lautor80/Homeprojekt/pull/798)) · Umfragen (`/tco/umfragen`, [#798](https://github.com/lautor80/Homeprojekt/pull/798)) · Hallenauswertung (`/tco/hallenauswertung`, [#801](https://github.com/lautor80/Homeprojekt/pull/801)) · Ideenbox (`/tco/ideen`, [#821](https://github.com/lautor80/Homeprojekt/pull/821)) · Fundsachen (`/tco/fundsachen`, [#823](https://github.com/lautor80/Homeprojekt/pull/823)) · Ausleihe (`/tco/ausleihe`, [#824](https://github.com/lautor80/Homeprojekt/pull/824)) · Dokumentensuche (`/tco/dokumentsuche`, [#825](https://github.com/lautor80/Homeprojekt/pull/825)) · Ankommen im Verein (`/tco/einarbeitung`, [#828](https://github.com/lautor80/Homeprojekt/pull/828)) · Zahlungen (`/tco/zahlungen`, [#839](https://github.com/lautor80/Homeprojekt/pull/839)) · Zahlungsauswertung (`/tco/zahlungsauswertung`, [#844](https://github.com/lautor80/Homeprojekt/pull/844)) · Versorgungsverträge (`/miete/versorgung`, [#861](https://github.com/lautor80/Homeprojekt/pull/861)) · Balkonkraftwerk (`/miete/balkonkraftwerk`, [#887](https://github.com/lautor80/Homeprojekt/pull/887)) · Rückmeldungen (`/tco/rueckmeldungen`, [#892](https://github.com/lautor80/Homeprojekt/pull/892))

### TC Oberthal

**Neu und geändert**

- 14.12.2026 Anwenderhandbuch: Bildschirmfotos in 43 Kapiteln (erfundene Namen), Bilder im Format, in der Hilfe und im PDF
- 14.12.2026 Vorstand Zuständigkeiten: Karten mit Innenabstand, Spaltenbreiten der Ressorttabelle
- 14.12.2026 Kontrolle Winterhallenrunde: Mannschaften mit Nummer (I/II) und Mehrfachauswahl im Filter
- 14.12.2026 Kontrolle Winterhallenrunde: Spieltage mit Bericht auch über Positionen „Winterhallenrunde <Datum>“ auf 8003 zuordnen
- 14.12.2026 Projekte: Dokumente per Drag & Drop, Verantwortlich nur aus dem Vorstand, Beginn/Ende als Tag
- 14.12.2026 Kontrolle Winterhallenrunde: Spieltage ohne Spielbericht aus Rechnungspositionen
- 14.12.2026 [#732](https://github.com/lautor80/Homeprojekt/pull/732) Anwenderhandbuch in der Hilfe mit PDF-Export, erste Kapitel
- 14.12.2026 [#733](https://github.com/lautor80/Homeprojekt/pull/733) Kontrolle Winterhallenrunde: Zuordnung über Erlöskonto 8009 und Namen
- 14.12.2026 [#736](https://github.com/lautor80/Homeprojekt/pull/736) Vorstand: eine Art Aufgabe in der Sitzung, eine Aufgabenliste mit Herkunft und Ressort
- 14.12.2026 [#737](https://github.com/lautor80/Homeprojekt/pull/737) Vorstand: Beschluss wirkt auf das Projekt, Betrag aus dem Projekt, Sicht „Mein Ressort“
- 14.12.2026 [#738](https://github.com/lautor80/Homeprojekt/pull/738) Checkliste im Projekt, Weg-Leiste, Schadensmeldung an den Vorstand geben
- 14.12.2026 [#739](https://github.com/lautor80/Homeprojekt/pull/739) Zuwendungsbestätigungen: Buchungen als erledigt / irrelevant kennzeichnen
- 14.12.2026 [#740](https://github.com/lautor80/Homeprojekt/pull/740) Kontrolle Winterhallenrunde: Ausdruck im TCO-Layout (DIN A4)
- 14.12.2026 [#741](https://github.com/lautor80/Homeprojekt/pull/741) Darkmode: Themenparkplatz aufgehübscht, ungültige Theme-Variablen korrigiert
- 14.12.2026 [#742](https://github.com/lautor80/Homeprojekt/pull/742) Vorstandssitzung: Aufgaben und Anlagen im TOP als Abschnittskarten, Aufgaben eingeklappt, Verlauf in der Protokollspalte
- 14.12.2026 [#743](https://github.com/lautor80/Homeprojekt/pull/743) Kapazitätsplanung im Vorstand: Belastung je Person und Monat aus Aufgaben und Projekten gegen das Angebot
- 14.12.2026 [#744](https://github.com/lautor80/Homeprojekt/pull/744) Projekte: FI-Belege verknüpfen, Dokumente in Paperless; Vorstandssitzung füllt den Bildschirm
- 14.12.2026 [#745](https://github.com/lautor80/Homeprojekt/pull/745) Umlaufbeschluss: immer Zweidrittelmehrheit
- 14.12.2026 [#746](https://github.com/lautor80/Homeprojekt/pull/746) Vorstandssitzung: Bildlaufleiste der Seite rollt nur die linke Spalte
- 14.12.2026 [#748](https://github.com/lautor80/Homeprojekt/pull/748) Kontrolle Winterhallenrunde: Preis ohne Rechnung, grüner Haken für alles bezahlt
- 14.12.2026 [#749](https://github.com/lautor80/Homeprojekt/pull/749) FI-Belege: Rechnungen einer aufgeteilten Buchung anzeigen statt Auswahl „Rechnung zuordnen“
- 14.12.2026 [#750](https://github.com/lautor80/Homeprojekt/pull/750) Umlaufbeschluss: Anlagen per Drag & Drop und Links in eigenem Rahmen
- 14.12.2026 [#751](https://github.com/lautor80/Homeprojekt/pull/751) Anlagen-Rahmen für alle Anwendungen, Projekt aus Thema anlegen
- 14.12.2026 [#752](https://github.com/lautor80/Homeprojekt/pull/752) FI-Belege: Seitenaufteilung – Beschreibung schmaler, Rechnungen je Zeile, Aktionen als Symbole
- 14.12.2026 [#754](https://github.com/lautor80/Homeprojekt/pull/754) Anwenderhandbuch Teil 5 Finanzen: alle Kapitel auf Tiefe FI-Belege
- 14.12.2026 [#755](https://github.com/lautor80/Homeprojekt/pull/755) Anwenderhandbuch Teil 4: Vereinsarbeit in FI-Belege-Tiefe
- 14.12.2026 [#756](https://github.com/lautor80/Homeprojekt/pull/756) Anwenderhandbuch Teile 2–3: Mein Bereich und Clubhaus in FI-Belege-Tiefe
- 14.12.2026 [#757](https://github.com/lautor80/Homeprojekt/pull/757) Anwenderhandbuch Teile 6–7: Auswertung und Administration in FI-Belege-Tiefe
- 15.12.2026 [#753](https://github.com/lautor80/Homeprojekt/pull/753) Thema-Dialog: alles ohne Scrollen, Aufgaben im Rahmen
- 15.12.2026 [#758](https://github.com/lautor80/Homeprojekt/pull/758) Kapazität: Bedarf als Säulendiagramm (gestapelt, Angebot als Linie)
- 15.12.2026 [#760](https://github.com/lautor80/Homeprojekt/pull/760) Anwenderhandbuch: jede Funktion je App mit Weg, Berechtigung und Folge
- 15.12.2026 [#761](https://github.com/lautor80/Homeprojekt/pull/761) Handbuch: Protokolle und System mit Funktionen im Einzelnen
- 15.12.2026 [#762](https://github.com/lautor80/Homeprojekt/pull/762) Anwenderhandbuch: Bildschirmfotos für Dialoge und Reiter
- 15.12.2026 [#764](https://github.com/lautor80/Homeprojekt/pull/764) Platzverwaltung: Serienbuchung als Dialog übernommen, eine App für Hallenwart und Sportwart
- 15.12.2026 [#766](https://github.com/lautor80/Homeprojekt/pull/766) Vorstand: Anlagen des Umlaufbeschlusses als Anlagen des TOP, Umlauf und Thema aus dem Eintrag erreichbar
- 15.12.2026 [#767](https://github.com/lautor80/Homeprojekt/pull/767) Vorstand: Abstimmung über Beschlüsse per QR-Code im Dialog „Neuer Beschluss“
- 15.12.2026 [#769](https://github.com/lautor80/Homeprojekt/pull/769) E-Mail: verpasste Geburtstagsglückwünsche nachholen, Glückwunsch nach erneutem Senden festhalten, Tippfehler in Adressen abfangen
- 15.12.2026 [#770](https://github.com/lautor80/Homeprojekt/pull/770) Handbuch: 12 Dialogbilder und 10 Bilder der abgeschalteten Apps
- 15.12.2026 [#771](https://github.com/lautor80/Homeprojekt/pull/771) Hallenabrechnung: Einmalkunde mit Verein/Firma und Anschrift
- 15.12.2026 [#772](https://github.com/lautor80/Homeprojekt/pull/772) Hallenrechnung: Dankessatz nur bei Hallenmiete
- 15.12.2026 [#774](https://github.com/lautor80/Homeprojekt/pull/774) Platzverwaltung: Serie buchen für Mannschaft / Gruppe (ohne Rechnung, Gruppe am Termin)
- 15.12.2026 [#778](https://github.com/lautor80/Homeprojekt/pull/778) Vereinsdrucke: weißes TCO-Logo im Kopfband, auch bei hinterlegtem BMP-Logo
- 16.12.2026 [#776](https://github.com/lautor80/Homeprojekt/pull/776) FI-Belege: Teilzahlungen an der Rechnungszeile statt im App-Kopf
- 16.12.2026 [#782](https://github.com/lautor80/Homeprojekt/pull/782) Handbuch: mindestens ein Bild je Unterkapitel
- 16.12.2026 [#784](https://github.com/lautor80/Homeprojekt/pull/784) Vereinsübersicht Halle: Referenzwerte für Jahre vor 2025 im Jahresvergleich
- 16.12.2026 [#785](https://github.com/lautor80/Homeprojekt/pull/785) Veröffentlichen: Instagram als dritter Kanal (#699)
- 16.12.2026 [#786](https://github.com/lautor80/Homeprojekt/pull/786) feat(kalender): Tagesansicht im Vereinskalender
- 16.12.2026 [#788](https://github.com/lautor80/Homeprojekt/pull/788) zod 4 und TypeScript 6.0 (ersetzt Dependabot-PRs 592 und 735)
- 16.12.2026 [#789](https://github.com/lautor80/Homeprojekt/pull/789) Turniere: Handbuch mit Spielersicht (Mein Turnier, Ergebnis am Platz, Neuberechnung); Ändern nur bei eigenen Ergebnissen
- 16.12.2026 [#790](https://github.com/lautor80/Homeprojekt/pull/790) Hallendialog ohne Querscrollen, Arbeitsstunden und Hinweise in Du-Form
- 16.12.2026 [#792](https://github.com/lautor80/Homeprojekt/pull/792) Vereinsübersicht Halle: Jahresvergleich gestapelt mit Jugendtraining
- 16.12.2026 [#793](https://github.com/lautor80/Homeprojekt/pull/793) feat(vereinsuebersicht): Jugendtraining als eigenes Segment im Hallendiagramm
- 16.12.2026 [#794](https://github.com/lautor80/Homeprojekt/pull/794) feat(handbuch): Prüfaufgabe für fällige Kapitel des Vereinshandbuchs (Issue 715, Stufe H4)
- 16.12.2026 [#795](https://github.com/lautor80/Homeprojekt/pull/795) Hallenabrechnung: Statusgruppen der Personenliste einklappbar mit Führungslinie
- 16.12.2026 [#796](https://github.com/lautor80/Homeprojekt/pull/796) Turniere: Gegner bestätigt Spieler-Ergebnisse, Meine Turniere im Mein Bereich
- 16.12.2026 [#798](https://github.com/lautor80/Homeprojekt/pull/798) Mitgliederumfragen, namentlich oder anonym (#686, U1)
- 17.12.2026 [#797](https://github.com/lautor80/Homeprojekt/pull/797) feat(kalender): Gruppenfilter als Mehrfachauswahl mit Checkboxen
- 17.12.2026 [#799](https://github.com/lautor80/Homeprojekt/pull/799) Kontrolle Winterhallenrunde: noch offener Betrag je Spieler
- 17.12.2026 [#800](https://github.com/lautor80/Homeprojekt/pull/800) Auswertungen: zweites Gruppenfeld und Heatmap, neue Felder der Hallenbuchungen (Hallenauswertung Stufe 1)
- 17.12.2026 [#801](https://github.com/lautor80/Homeprojekt/pull/801) Hallenauswertung: Überblick, Wann, Wer, Vorhersage + Tipp in Platz buchen
- 17.12.2026 [#802](https://github.com/lautor80/Homeprojekt/pull/802) Hallenauswertung: eigenes Recht tco.halle:auswertung, vorbelegt für Rollen mit Hallenabrechnung anzeigen
- 17.12.2026 [#804](https://github.com/lautor80/Homeprojekt/pull/804) Platz buchen: Vorkasse für Erstkunden per SumUp/PayPal (Issue #558)
- 17.12.2026 [#816](https://github.com/lautor80/Homeprojekt/pull/816) FI Bankimport: Zahler über die IBAN erkennen (Issue #813)
- 17.12.2026 [#817](https://github.com/lautor80/Homeprojekt/pull/817) FI Bankimport: Trefferqualität der Kontierungsvorschläge (Issue #815)
- 17.12.2026 [#818](https://github.com/lautor80/Homeprojekt/pull/818) Platzampel, Zustandsmeldung, Sperre bis „geplant bis“ und Wiedereinplanen (#805)
- 17.12.2026 [#819](https://github.com/lautor80/Homeprojekt/pull/819) Generalversammlung: Blockwahl des Vorstands (#806)
- 17.12.2026 [#820](https://github.com/lautor80/Homeprojekt/pull/820) Vereinskalender: Fahrgemeinschaften zu Auswärtsspielen
- 17.12.2026 [#821](https://github.com/lautor80/Homeprojekt/pull/821) Neue App Ideenbox, Reiter „Ideen“ in den Vorstandssitzungen
- 17.12.2026 [#823](https://github.com/lautor80/Homeprojekt/pull/823) Neue App Fundsachen
- 17.12.2026 [#824](https://github.com/lautor80/Homeprojekt/pull/824) Verleih an Mitglieder (Ballmaschine, Leihschläger) mit QR-Code
- 17.12.2026 [#825](https://github.com/lautor80/Homeprojekt/pull/825) Dokumentensuche: Livesuche in Paperless als App und im Linkdialog der Anlagen
- 17.12.2026 [#827](https://github.com/lautor80/Homeprojekt/pull/827) feat(dokumentsuche): Paperless-Suche im Linkdialog der Sitzung und in der Schadensmeldung
- 17.12.2026 [#828](https://github.com/lautor80/Homeprojekt/pull/828) Ankommen im Verein: Startplan für Neumitglieder mit Ansprechpartnern je Schritt
- 17.12.2026 [#832](https://github.com/lautor80/Homeprojekt/pull/832) feat(vorkasse): Kennzeichen Vorkasse je Person (Standard/immer/nie)
- 17.12.2026 [#833](https://github.com/lautor80/Homeprojekt/pull/833) feat(halle): Buchungsvorlauf folgt dem angeklickten Heatmap-Feld
- 17.12.2026 [#835](https://github.com/lautor80/Homeprojekt/pull/835) feat(online-zahlung): alle Zahlungen des SumUp-Kontos abrufen
- 18.12.2026 [#836](https://github.com/lautor80/Homeprojekt/pull/836) Vorstand: Reiter neu angeordnet, Aufgaben-Filter im Tabellenkopf
- 18.12.2026 [#837](https://github.com/lautor80/Homeprojekt/pull/837) Vereinsübersicht: Hallendiagramm zählt Jugendtraining nur einmal
- 18.12.2026 [#838](https://github.com/lautor80/Homeprojekt/pull/838) feat(theke): Theke als Kasse – Häufig, Sofort kassieren, Rückgeld, Gutschein einlösen, Kasse zählen, Storno-Rückfrage
- 18.12.2026 [#839](https://github.com/lautor80/Homeprojekt/pull/839) feat(zahlungen): App Zahlungen – SumUp speichern, Abgleich mit Portal-Belegen
- 18.12.2026 [#840](https://github.com/lautor80/Homeprojekt/pull/840) Theke: Kartenzahlung am SumUp Solo direkt aus dem Beleg
- 18.12.2026 [#841](https://github.com/lautor80/Homeprojekt/pull/841) feat(halle): Hallenauswertung zeigt Abo, Einzel, Jugendtraining und Training in festen Farben
- 18.12.2026 [#842](https://github.com/lautor80/Homeprojekt/pull/842) Theke: Gruppen, Produktbilder, Beilagen/Extras, Kassensturz und Kassenberichte
- 18.12.2026 [#843](https://github.com/lautor80/Homeprojekt/pull/843) feat(halle): Heatmap „Alle“ zeigt die Arten farbig je Feld
- 18.12.2026 [#844](https://github.com/lautor80/Homeprojekt/pull/844) feat(zahlungen): Zahlungsauswertung – Infosystem über mehrere Jahre mit Kacheln
- 18.12.2026 [#846](https://github.com/lautor80/Homeprojekt/pull/846) Vereinskalender: Spielorte mit Geokoordinaten (Google Maps) und Klärung
- 18.12.2026 [#847](https://github.com/lautor80/Homeprojekt/pull/847) Zahlungen: nur ein Rollbalken – Tabelle füllt den Rest der Seite
- 18.12.2026 [#848](https://github.com/lautor80/Homeprojekt/pull/848) Platz: Kassen-/Hallenwart buchen auch außerhalb der Gültigkeit des Platzes
- 18.12.2026 [#849](https://github.com/lautor80/Homeprojekt/pull/849) Upload „Überweisung an Einreicher“: Push an den Einreicher nach der Überweisung
- 18.12.2026 [#850](https://github.com/lautor80/Homeprojekt/pull/850) Hallenauswertung: Zeitraum im Wochenverlauf wählbar, kein unnötiger Rollbalken
- 18.12.2026 [#851](https://github.com/lautor80/Homeprojekt/pull/851) Rundschreiben: Veranstaltungen aus dem Vereinskalender verlinken (Knopf direkt zum Termin)
- 18.12.2026 [#852](https://github.com/lautor80/Homeprojekt/pull/852) Spielorte: Anlagen aller STB-Vereine mit Adresse und Koordinaten
- 18.12.2026 [#853](https://github.com/lautor80/Homeprojekt/pull/853) Vereinskalender: fehlende Spielorte beim nuLiga-Import automatisch mit Adresse anlegen
- 18.12.2026 [#854](https://github.com/lautor80/Homeprojekt/pull/854) Hallenauswertung: Abos, Jugendtraining und Training auch in künftigen Wochen
- 18.12.2026 [#855](https://github.com/lautor80/Homeprojekt/pull/855) test(tco): Spielorte-Test startet ohne die Vereinsanlagen aus Migration 229
- 18.12.2026 [#856](https://github.com/lautor80/Homeprojekt/pull/856) Vorkasse: E-Mails reserviert, bezahlt (mit Rechnung), verfallen; Frist bis Spielbeginn
- 18.12.2026 [#857](https://github.com/lautor80/Homeprojekt/pull/857) Mahnwesen: Vorkasse für säumige Zahler, eine Zahlung für Stunde + angemahnte Rechnungen
- 19.12.2026 [#858](https://github.com/lautor80/Homeprojekt/pull/858) Rundschreiben: Push, Veranstaltungssuche, „alle aktiven“ wie Mitgliederliste
- 19.12.2026 [#859](https://github.com/lautor80/Homeprojekt/pull/859) Geburtstagsglückwunsch zusätzlich per Push aufs Handy
- 19.12.2026 [#860](https://github.com/lautor80/Homeprojekt/pull/860) Jugendtraining: Trainingszeiten auf dem iPhone sauber als Karten
- 19.12.2026 [#864](https://github.com/lautor80/Homeprojekt/pull/864) Geburtstag: von Hand nur per Push gratulieren (Versandart im Dialog Gratulieren)
- 19.12.2026 [#865](https://github.com/lautor80/Homeprojekt/pull/865) Vereinskalender: Fahrgemeinschaft als Autos-Karten in der Teilnehmerliste, „Komme selbst“
- 20.12.2026 [#866](https://github.com/lautor80/Homeprojekt/pull/866) Hallenabrechnung: Vorkasse sichtbar machen + Filter Zahlweg
- 20.12.2026 [#867](https://github.com/lautor80/Homeprojekt/pull/867) Hallenabrechnung: nur offene Spieltage aus Spielbericht anbieten, Vermerk „Abgerechnet“ im Spielbericht
- 20.12.2026 [#868](https://github.com/lautor80/Homeprojekt/pull/868) SumUp-Gebühren, Sammelgutschrift aufteilen, Kontenfindung pflegen
- 20.12.2026 [#874](https://github.com/lautor80/Homeprojekt/pull/874) Vereinskalender: Fahrgemeinschaft als Seitenleiste „Anfahrt“
- 20.12.2026 [#876](https://github.com/lautor80/Homeprojekt/pull/876) Vermietung: Zählerstände erfassen wie beim TCO (gemeinsamer Baustein, Foto, Ändern, Handy-Rundgang, QR-Code)
- 20.12.2026 [#878](https://github.com/lautor80/Homeprojekt/pull/878) Vereinskalender: Route zum Spielort mit Karte und Fahrzeit (kostenloser OSRM-Server), Push 1 Std. vor Abfahrt
- 20.12.2026 [#885](https://github.com/lautor80/Homeprojekt/pull/885) Scannen in der Ablagebox der Navigation, Mitglieder-Dokumente am Handy lesbar
- 20.12.2026 [#888](https://github.com/lautor80/Homeprojekt/pull/888) Abo-Saison: Übernahme der Vorjahres-Abos abschließen bzw. zurücknehmen – ohne E-Mail, laufende Abos bleiben
- 20.12.2026 [#889](https://github.com/lautor80/Homeprojekt/pull/889) Vereinskalender: Fahrgemeinschaft auf dem Handy wieder direkt im Termin
- 20.12.2026 [#890](https://github.com/lautor80/Homeprojekt/pull/890) Abo-Saison: offene Vorjahres-Bestätigungen sperren ab Saisonbeginn nichts mehr; Folgejahr über den Jahreswechsel getestet, Gültigkeit gilt in der Belegung nur für Mitglieder
- 20.12.2026 [#892](https://github.com/lautor80/Homeprojekt/pull/892) App Rückmeldungen: Auswertung von Zusagen für Medenspiele und Termine
- 20.12.2026 [#893](https://github.com/lautor80/Homeprojekt/pull/893) SumUp: Halle und Theke auch ohne Auszahlungsdaten trennen, Summen je Zweck
- 20.12.2026 [#895](https://github.com/lautor80/Homeprojekt/pull/895) Hallen-Abos: Folgesaison, jederzeit bewerben, Saisonplan, Verein reserviert
- 20.12.2026 [#896](https://github.com/lautor80/Homeprojekt/pull/896) Abo-Bewerbung: Folgesaison zeigt den Abo-Preis einmal für die ganze Saison (nicht × Termine), Hinweis nur noch „Es entscheidet die Reihenfolge auf der Warteliste“
- 20.12.2026 [#898](https://github.com/lautor80/Homeprojekt/pull/898) Platzverwaltung: kein doppelter Scrollbalken in Belegung
- 20.12.2026 [#900](https://github.com/lautor80/Homeprojekt/pull/900) Hallenrechnungen zusammenfassen (Status 7) und Hauptzahler in Zuordnung/Automatisch zuordnen

**Fehlerbehebung**

- 16.12.2026 [#781](https://github.com/lautor80/Homeprojekt/pull/781) fix(vorstand): Markdown-Anlagen bleiben im Portal, kein täglicher Neuversuch bei abgelehntem Dateityp
- 16.12.2026 [#783](https://github.com/lautor80/Homeprojekt/pull/783) fix(fi): Konto-Feld – Vorgabe beim Betreten markieren, Eingabe ersetzt alten Wert
- 17.12.2026 [#829](https://github.com/lautor80/Homeprojekt/pull/829) fix(tco): Platzampel ohne heute geschlossene Plätze
- 17.12.2026 [#830](https://github.com/lautor80/Homeprojekt/pull/830) fix(dokumentsuche): Suchbereich Buchhaltung für Rechnungen und Belege
- 17.12.2026 [#831](https://github.com/lautor80/Homeprojekt/pull/831) fix(halle): Hallenauswertung zählt Jugendtraining nur einmal, ohne Betrag und nicht als Bucher
- 18.12.2026 [#845](https://github.com/lautor80/Homeprojekt/pull/845) Theke-Gruppen: Symbol ist Pflicht, Emoji-Auswahl im Dialog
- 20.12.2026 [#875](https://github.com/lautor80/Homeprojekt/pull/875) fix(rechte): Kontenfindung und Gutscheine nicht mehr für Mitglieder/Hallenbucher
- 20.12.2026 [#880](https://github.com/lautor80/Homeprojekt/pull/880) fix(rechte): Meine Gutscheine & Co. setzen kein Verwaltungsrecht voraus

### Euroflex

**Neu und geändert**

- 15.12.2026 [#768](https://github.com/lautor80/Homeprojekt/pull/768) feat(euroflex): Rechnung zeigt belieferten Markt mit GLN und Holzträger einzeln
- 20.12.2026 [#884](https://github.com/lautor80/Homeprojekt/pull/884) Transport: Paperless-Dokument verknüpfen im Auftrag (Suche im Euroflex-Paperless)

### Vermietung

**Neu und geändert**

- 19.12.2026 [#861](https://github.com/lautor80/Homeprojekt/pull/861) Vermietung: Versorgungsverträge je Zähler (Strom, Wärmepumpe)
- 19.12.2026 [#862](https://github.com/lautor80/Homeprojekt/pull/862) Versorgungsverträge: Drag & Drop auf Seite und Zählerkarte, Kosten je Monat in den laufenden Kosten
- 19.12.2026 [#863](https://github.com/lautor80/Homeprojekt/pull/863) Versorgungsverträge: Online-Zugang (Kundenportal, Benutzername, Passwort) je Vertrag
- 20.12.2026 [#869](https://github.com/lautor80/Homeprojekt/pull/869) Vermietung: mehrere Häuser (eigenes Wohnhaus) und Import von Zählerständen
- 20.12.2026 [#870](https://github.com/lautor80/Homeprojekt/pull/870) feat(miete): Zähler ausblenden und löschen, Verträge löschen, Zählerstände je Jahr
- 20.12.2026 [#871](https://github.com/lautor80/Homeprojekt/pull/871) Vermietung: Gas m³ → kWh, Verbrauch seit Vertragsbeginn
- 20.12.2026 [#872](https://github.com/lautor80/Homeprojekt/pull/872) Versorgung: Gültig ab änderbar, erster Preis folgt Lieferbeginn, Links beim neuen Vertrag
- 20.12.2026 [#873](https://github.com/lautor80/Homeprojekt/pull/873) feat(miete): Folgevertrag und geplanter Jahresverbrauch je Versorgungsvertrag
- 20.12.2026 [#877](https://github.com/lautor80/Homeprojekt/pull/877) Vermietung: Zugriff je Haus bzw. Wohnung, monatliche Push-Erinnerung an Zählerstände
- 20.12.2026 [#881](https://github.com/lautor80/Homeprojekt/pull/881) Vermietung: eigenes Recht „Nur Zählerstände erfassen“ (Hausmeister), ohne zweite Kachel
- 20.12.2026 [#882](https://github.com/lautor80/Homeprojekt/pull/882) Paperless im Kontext: Vermietung sucht im eigenen Paperless, nicht im TCO
- 20.12.2026 [#883](https://github.com/lautor80/Homeprojekt/pull/883) Vermietung: monatlicher Abschlag im Dialog Vertrag ändern
- 20.12.2026 [#886](https://github.com/lautor80/Homeprojekt/pull/886) Vermietung: Laufende Kosten ohne Seitenscroll (Reiter)
- 20.12.2026 [#887](https://github.com/lautor80/Homeprojekt/pull/887) Vermietung: App Balkonkraftwerk (Anker-Import, Auswertung über Jahre, Kachel)
- 20.12.2026 [#894](https://github.com/lautor80/Homeprojekt/pull/894) feat(miete): Trend mit Saisonprofil und Balkonkraftwerk-Abruf aus der Anker-Cloud
- 20.12.2026 [#899](https://github.com/lautor80/Homeprojekt/pull/899) feat(miete): Balkonkraftwerk – Netzbezug, Eigenbedarf der Anlage und Einspeisung; nur noch der Reiter rollt

**Fehlerbehebung**

- 20.12.2026 [#897](https://github.com/lautor80/Homeprojekt/pull/897) Balkonkraftwerk: Hinweis auf fehlendes Importrecht

### WCA Zeitenkontrolle

**Neu und geändert**

- 17.12.2026 [#803](https://github.com/lautor80/Homeprojekt/pull/803) WCA Zeitenkontrolle: Regeln im Drilldown, WCMS-Ticketnummer gilt als ID, Kachel Billable-Verlauf

### Portalbasis

**Neu und geändert**

- 14.12.2026 docs(vorstand): Umlaufbeschluss – Zweidrittelmehrheit (#745), Anlagen am Thema, Paperless-Stimmliste
- 14.12.2026 [#747](https://github.com/lautor80/Homeprojekt/pull/747) Favoriten: Apps anpinnen (Stern) und häufig genutzte, auf der Startseite und in der Seitenleiste
- 15.12.2026 [#759](https://github.com/lautor80/Homeprojekt/pull/759) Statistik: Nutzung je Funktion und Person
- 15.12.2026 [#763](https://github.com/lautor80/Homeprojekt/pull/763) feat(mail): Einzelheiten im E-Mail-Protokoll und automatische Wiederholung vorübergehender Fehler
- 15.12.2026 [#765](https://github.com/lautor80/Homeprojekt/pull/765) docs(platzverwaltung): Serie buchen als Dialog der Platzverwaltung dokumentiert
- 15.12.2026 [#773](https://github.com/lautor80/Homeprojekt/pull/773) Startseite: Rücksprung aus einer App zur zuletzt geöffneten Kachel
- 15.12.2026 [#775](https://github.com/lautor80/Homeprojekt/pull/775) feat(start): Anzahlen auf weiteren Kacheln
- 16.12.2026 [#779](https://github.com/lautor80/Homeprojekt/pull/779) useBreite: Element nach Neu-Einhängen wieder messen
- 16.12.2026 [#780](https://github.com/lautor80/Homeprojekt/pull/780) Startseite: Kachel Claude-Verbrauch (genutztes Guthaben in Euro, Reichweite) hinter Einstellungen
- 16.12.2026 [#787](https://github.com/lautor80/Homeprojekt/pull/787) Startseite: Kacheln selbst anordnen – ziehen, Ordner, ausblenden
- 16.12.2026 [#791](https://github.com/lautor80/Homeprojekt/pull/791) build(deps): bump the klein group with 4 updates
- 20.12.2026 [#879](https://github.com/lautor80/Homeprojekt/pull/879) Scannen mit der Kamera: Blatt gerade ziehen, mehrere Seiten als ein PDF nach Paperless
- 20.12.2026 [#891](https://github.com/lautor80/Homeprojekt/pull/891) Scannen: Scan-Dialog bleibt nach dem Foto (Handy)

**Fehlerbehebung**

- 15.12.2026 [#777](https://github.com/lautor80/Homeprojekt/pull/777) fix(jobs): Reiterleiste überdeckt Filter nicht mehr, nur die Läufe-Tabelle rollt, Filter wirken sofort
- 17.12.2026 [#822](https://github.com/lautor80/Homeprojekt/pull/822) fix(diagramme): kein Flackern an der Breitengrenze 500 px (Hallenauswertung im Vollbild)
- 17.12.2026 [#826](https://github.com/lautor80/Homeprojekt/pull/826) fix(darstellung): Reiterinhalt rollt auf Handy/Tablet nicht selbst – Scrollen im Vereinskalender hing am iPhone
- 17.12.2026 [#834](https://github.com/lautor80/Homeprojekt/pull/834) fix(schnittstellen): gespeicherte Zugangsdaten nach Reiterwechsel, Stand bei Standardadresse

## Version 0.6

07.12.2026 – 13.12.2026 · KW 50 · 175 Änderungen

Schwerpunkte: TC Oberthal 117 · Euroflex 2 · Vermietung 1 · Portalbasis 55

**Neue Apps:** Kassenprüfung (`/tco/kassenpruefung`, [#563](https://github.com/lautor80/Homeprojekt/pull/563)) · Meine Gutscheine (`/tco/meine-gutscheine`, [#564](https://github.com/lautor80/Homeprojekt/pull/564)) · Gutscheine (`/tco/gutscheine`, [#564](https://github.com/lautor80/Homeprojekt/pull/564)) · Meine Aufgaben (`/tco/meine-aufgaben`, [#568](https://github.com/lautor80/Homeprojekt/pull/568)) · Hilfe und Videos (`/hilfe`, [#597](https://github.com/lautor80/Homeprojekt/pull/597)) · Hilfe und Neuigkeiten (`/admin/hilfe`, [#597](https://github.com/lautor80/Homeprojekt/pull/597)) · Auswertungen (`/tco/auswertungen`, [#622](https://github.com/lautor80/Homeprojekt/pull/622)) · Cockpits (`/tco/cockpits`, [#623](https://github.com/lautor80/Homeprojekt/pull/623)) · Veröffentlichen (`/tco/veroeffentlichen`, [#718](https://github.com/lautor80/Homeprojekt/pull/718)) · Vereinshandbuch (`/tco/handbuch`, [#723](https://github.com/lautor80/Homeprojekt/pull/723))

### TC Oberthal

**Neu und geändert**

- 07.12.2026 [#526](https://github.com/lautor80/Homeprojekt/pull/526) Clubhaus: Getränkebelege aus dem KI-JSON – „abrechnen als“ und Rechnung aus dem Beleg anlegen (#521)
- 07.12.2026 [#527](https://github.com/lautor80/Homeprojekt/pull/527) Dokumenteneingang: Knopf „Spam“ in Prüfliste und Protokoll
- 07.12.2026 [#530](https://github.com/lautor80/Homeprojekt/pull/530) nuLiga-Import: weitere Vereine (SG Altenkessel/Oberthal) einstellbar
- 07.12.2026 [#531](https://github.com/lautor80/Homeprojekt/pull/531) Spielerdaten und nuLiga-Austritte zu einer App zusammengeführt
- 07.12.2026 [#532](https://github.com/lautor80/Homeprojekt/pull/532) Dokumenteneingang: Knopf „Spam“ nimmt den Absender in die Regel auf
- 07.12.2026 [#535](https://github.com/lautor80/Homeprojekt/pull/535) Kalender: Medenspiel-Anmeldung nur für gemeldete Spieler
- 07.12.2026 [#536](https://github.com/lautor80/Homeprojekt/pull/536) Rechnung ohne Hallenbuchung aus Spielbericht; Job „Automatisch zuordnen“
- 07.12.2026 [#537](https://github.com/lautor80/Homeprojekt/pull/537) Aus Spielbericht: Mannschaft anzeigen, verrechnete Spieltage ausblenden, ohne Einzel/Doppel-Auswahl
- 07.12.2026 [#539](https://github.com/lautor80/Homeprojekt/pull/539) Aus Spielbericht: Text des Spielberichts als Positionstext
- 07.12.2026 [#541](https://github.com/lautor80/Homeprojekt/pull/541) Medenspiel: Teilnehmerlisten nach LK sortiert
- 07.12.2026 [#543](https://github.com/lautor80/Homeprojekt/pull/543) Spielerdaten: Mitgliederliste per Browser-Skript direkt aus nuLiga holen
- 07.12.2026 [#545](https://github.com/lautor80/Homeprojekt/pull/545) Clubhausabrechnung: Getränke und Preise direkt pflegen
- 07.12.2026 [#547](https://github.com/lautor80/Homeprojekt/pull/547) Spielberichte: alte Spieltage ohne Ergebnis ausblenden
- 07.12.2026 [#548](https://github.com/lautor80/Homeprojekt/pull/548) Job „Geburtstagsglückwünsche per E-Mail“ unter Mitglieder
- 07.12.2026 [#553](https://github.com/lautor80/Homeprojekt/pull/553) Clubhausabrechnung: Job „Aus Belegen anlegen“, Produktliste für n8n, Originaltext im PDF (#521)
- 07.12.2026 [#555](https://github.com/lautor80/Homeprojekt/pull/555) Halle verschlossen: Push an den Hallenwart bei Hallenbuchung ohne Hallenschlüssel
- 07.12.2026 [#559](https://github.com/lautor80/Homeprojekt/pull/559) Arbeitsstunden: Fehlbeträge einziehen (Forderungen in der Sollstellung)
- 07.12.2026 [#561](https://github.com/lautor80/Homeprojekt/pull/561) Vereinskalender: Warteliste mit Nachrücken, Helferplan und Teilnahmegebühr
- 07.12.2026 [#562](https://github.com/lautor80/Homeprojekt/pull/562) Sitzungen und Generalversammlung: Anwesenheit der Mitglieder per QR-Code
- 07.12.2026 [#563](https://github.com/lautor80/Homeprojekt/pull/563) Kassenprüfung als eigener Ablauf (Bestände, Stichprobe, Feststellungen, Prüfbericht)
- 07.12.2026 [#564](https://github.com/lautor80/Homeprojekt/pull/564) Gutscheine und Zehnerkarten: Gutschein-PDF, Einlösecode, automatische Verrechnung als Rechnungsposition
- 08.12.2026 [#566](https://github.com/lautor80/Homeprojekt/pull/566) Gutschein für alles, Zehnerkarte als Produkt (120 €), Online-Zahlung über SumUp und PayPal
- 08.12.2026 [#567](https://github.com/lautor80/Homeprojekt/pull/567) Gutschein bestellen und überweisen (GiroCode, gültig nach Zahlungseingang)
- 08.12.2026 [#568](https://github.com/lautor80/Homeprojekt/pull/568) Themenparkplatz: unveränderliche Anmerkungen, Checklistenschritte als Aufgaben, Helfer
- 08.12.2026 [#569](https://github.com/lautor80/Homeprojekt/pull/569) Gutschein-Bestellung: Rechnung sofort in Paperless, Storno mit Notiz und SAP
- 08.12.2026 [#571](https://github.com/lautor80/Homeprojekt/pull/571) Vorstand-Editor: Einrücken mit Tab / Umschalt+Tab
- 08.12.2026 [#574](https://github.com/lautor80/Homeprojekt/pull/574) Varianten: Analyse, Instandhaltung und Hallenschlüssel auf core.varianten (B1)
- 08.12.2026 [#576](https://github.com/lautor80/Homeprojekt/pull/576) Vorstand: Fehler aus dem Review, einheitliche Fristen, Themen zusammenführen
- 08.12.2026 [#578](https://github.com/lautor80/Homeprojekt/pull/578) Oberfläche: Handy-Darstellung zentral (Titel, Umschalter, Kennzahl-Kacheln, Seitenrand)
- 08.12.2026 [#580](https://github.com/lautor80/Homeprojekt/pull/580) Gemeinsame Bremse für öffentliche Aufrufe und „heute“ in Europe/Berlin
- 08.12.2026 [#582](https://github.com/lautor80/Homeprojekt/pull/582) Oberfläche: Bildschirmbreiten zentral (geraet.ts)
- 08.12.2026 [#583](https://github.com/lautor80/Homeprojekt/pull/583) Vorstand-App: einheitlicher Kopf, Einstellungen-Kapitel, gemeinsame Folien, Ziehen/Strg+V, Dateien aufgeteilt
- 08.12.2026 [#585](https://github.com/lautor80/Homeprojekt/pull/585) Beträge einheitlich lesen und anzeigen, ESLint und Dependabot
- 08.12.2026 [#586](https://github.com/lautor80/Homeprojekt/pull/586) Vorstand: Aufgaben „nur meine“ und nach Thema gruppiert; Gruppierung in Tabellenvarianten
- 08.12.2026 [#593](https://github.com/lautor80/Homeprojekt/pull/593) Fehler beim Laden melden statt verschlucken
- 08.12.2026 [#596](https://github.com/lautor80/Homeprojekt/pull/596) Vorstand: Aufgaben mit Umschalter Meine \| Alle
- 08.12.2026 [#601](https://github.com/lautor80/Homeprojekt/pull/601) Dialoge: fünf feste Breiten S/M/L/XL/XXL
- 08.12.2026 [#602](https://github.com/lautor80/Homeprojekt/pull/602) Platz buchen: Benachrichtigungen mit Einstellungen, Kalendereintrag, Plätze sperren, freie Zeit suchen, vormerken
- 08.12.2026 [#604](https://github.com/lautor80/Homeprojekt/pull/604) Trainingsfreie Tage aus dem Trainingsplan in der Trainerrückmeldung
- 09.12.2026 [#607](https://github.com/lautor80/Homeprojekt/pull/607) Vorstand: Antworten am Thema, Schritte in zweiter Spalte, Einreicher aufgelöst
- 09.12.2026 [#608](https://github.com/lautor80/Homeprojekt/pull/608) Vorstandssitzungen: Signatur des Protokolls, digitale Abstimmung, Paperless-Ablage bei Freigabe
- 09.12.2026 [#613](https://github.com/lautor80/Homeprojekt/pull/613) Vereinsübersicht: Laden je Bereich, Rechte je Bereich, einheitliche Kacheln mit Absprung, Sprungleiste
- 09.12.2026 [#614](https://github.com/lautor80/Homeprojekt/pull/614) Diagramme in gemessener Breite (gemeinsame Bausteine im Kern), Detail-Popups der Vereinsübersicht mit ResponsiveTable
- 09.12.2026 [#615](https://github.com/lautor80/Homeprojekt/pull/615) Vorstandssitzung/Vereinskalender: Link zur Online-Teilnahme (Teams) pflegen und gut sichtbar anzeigen
- 09.12.2026 [#616](https://github.com/lautor80/Homeprojekt/pull/616) Vorstandssitzung: geplante Dauer je Tagesordnungspunkt und verplante Zeit der Sitzung
- 09.12.2026 [#617](https://github.com/lautor80/Homeprojekt/pull/617) Vorstandssitzung: Erfasser und Zeitpunkt bei Infos, Beschlüssen und Aufgaben
- 09.12.2026 [#618](https://github.com/lautor80/Homeprojekt/pull/618) Thema-Dialog: Kopf und Stammdaten fixiert, nur der Bereich ab der Beschreibung scrollt
- 09.12.2026 [#619](https://github.com/lautor80/Homeprojekt/pull/619) Gutscheine: Bestand (Backlog) anzeigen, 0-€-Rechnungen mit dem Versand bezahlt
- 09.12.2026 [#620](https://github.com/lautor80/Homeprojekt/pull/620) Themenparkplatz: Schritte als Checkliste speichern, Schritte im Tagesordnungspunkt bearbeiten
- 09.12.2026 [#622](https://github.com/lautor80/Homeprojekt/pull/622) Auswertungen: ein Designer für Eigene Werte und Diagramme (B0)
- 09.12.2026 [#623](https://github.com/lautor80/Homeprojekt/pull/623) Cockpits: eigene Übersichten aus Bausteinen des Katalogs (BI B1)
- 09.12.2026 [#624](https://github.com/lautor80/Homeprojekt/pull/624) Cockpits: Vereinsübersicht als Standard-Cockpit „Verein“ (BI B4)
- 09.12.2026 [#625](https://github.com/lautor80/Homeprojekt/pull/625) Cockpits und Auswertungen: Drilldown und Export (BI B2)
- 09.12.2026 [#626](https://github.com/lautor80/Homeprojekt/pull/626) Cockpits: Abos und Alarme als persönliche Meldung unter der Glocke (BI B3)
- 09.12.2026 [#631](https://github.com/lautor80/Homeprojekt/pull/631) feat(rundschreiben): Editor mit Formatierung und Bildern im Text, HTML-Mail im Vereinslayout
- 09.12.2026 [#632](https://github.com/lautor80/Homeprojekt/pull/632) Kassenprüfung: Prüfer aus Mitgliederstamm, Bestandsabgleich mit Haken, Zufallsstichprobe je Konto; eine Scrollbar
- 09.12.2026 [#633](https://github.com/lautor80/Homeprojekt/pull/633) feat(rundschreiben): eigenes HTML hochladen – ganze Mail, Platzhalter maskiert ersetzt, bereinigt nach Positivliste
- 10.12.2026 [#634](https://github.com/lautor80/Homeprojekt/pull/634) feat(rundschreiben): Sendedatum – terminieren, umterminieren, aufheben; Job sendet zum Zeitpunkt
- 10.12.2026 [#635](https://github.com/lautor80/Homeprojekt/pull/635) Kassenprüfung: Probe Vorjahr/Folgejahr, Dokumente, Bestätigung per QR-Code, Dank-E-Mail
- 11.12.2026 [#647](https://github.com/lautor80/Homeprojekt/pull/647) FI-Belege: Belegverknüpfung lösen nur mit eigenem Recht (Kassenwart) (#644)
- 11.12.2026 [#648](https://github.com/lautor80/Homeprojekt/pull/648) Einheitliche Aufgaben-Ansicht für alle Aufgabenlisten (Issue 643)
- 11.12.2026 [#651](https://github.com/lautor80/Homeprojekt/pull/651) Sponsoren: Rechnungen aus Verträgen, Abrechnungsplan, Spende ohne Rechnung (#645)
- 11.12.2026 [#652](https://github.com/lautor80/Homeprojekt/pull/652) Folien: eigene Kennzahlen mit Berichtsjahr statt Sitzungsjahr
- 11.12.2026 [#657](https://github.com/lautor80/Homeprojekt/pull/657) Auswertungen: Zeitraum bis 10 Jahre, Top-5-Konten mit Kommentar auf eine Folie
- 11.12.2026 [#659](https://github.com/lautor80/Homeprojekt/pull/659) Auswertungen: verknüpfte Tabellen über bis zu 3 Ebenen, Datenbaum (#656, Stufe 1)
- 11.12.2026 [#660](https://github.com/lautor80/Homeprojekt/pull/660) Auswertungen: Datenquelle Hallenstunden je Preisklasse (#656, Stufe 1b)
- 11.12.2026 [#661](https://github.com/lautor80/Homeprojekt/pull/661) Auswertungen: „hat viele“ als Wert je Zeile und Filter „hat Einträge“ (#656, Stufe 2)
- 11.12.2026 [#662](https://github.com/lautor80/Homeprojekt/pull/662) Auswertungen: Rechte auf dem Pfad sichtbar, Freigabe je Bereich, Einzelwerte zeigen (#656, Stufe 3)
- 11.12.2026 [#663](https://github.com/lautor80/Homeprojekt/pull/663) Sponsoren: Suchtreffer öffnet den Sponsor direkt (?id=) (Issue 654)
- 11.12.2026 [#664](https://github.com/lautor80/Homeprojekt/pull/664) Auswertungen: Datenmodelle sichern und wiederverwenden (#656, Stufe 4)
- 11.12.2026 [#668](https://github.com/lautor80/Homeprojekt/pull/668) Auswertungen: Verbleib je Jahrgang (Kohorte) (#656, Stufe 5)
- 11.12.2026 [#669](https://github.com/lautor80/Homeprojekt/pull/669) Dateiablage Stufe 1: Vorstands-Anlagen in Paperless, Portal speichert nur die Verknüpfung (#639)
- 11.12.2026 [#670](https://github.com/lautor80/Homeprojekt/pull/670) Aufgaben-Ansicht: Links zur Aufgabe hinzufügen
- 11.12.2026 [#674](https://github.com/lautor80/Homeprojekt/pull/674) Folie Top-5-Konten: Kacheln eingepasst, Vorjahr in der Kachel
- 11.12.2026 [#676](https://github.com/lautor80/Homeprojekt/pull/676) Folien: Aufteilung frei definieren – Raster-Editor und eigene Layouts (#655)
- 11.12.2026 [#677](https://github.com/lautor80/Homeprojekt/pull/677) feat(rundschreiben): mehrere Sendetermine je Rundschreiben
- 11.12.2026 [#678](https://github.com/lautor80/Homeprojekt/pull/678) Platz: einmalige Sperrzeit/Veranstaltung gilt an ihrem Tag, Kopfzeile fixiert (#672)
- 11.12.2026 [#679](https://github.com/lautor80/Homeprojekt/pull/679) Vorstand: abgelegtes Protokoll als Verknüpfung in den Anlagen (#666)
- 12.12.2026 [#681](https://github.com/lautor80/Homeprojekt/pull/681) Platzverwaltung: fixierte Kopfzeile bei Abos, Benutzern und Zugängen (#672)
- 12.12.2026 [#684](https://github.com/lautor80/Homeprojekt/pull/684) feat(vorstand): Umlaufbeschluss – online abstimmen zwischen den Sitzungen
- 12.12.2026 [#689](https://github.com/lautor80/Homeprojekt/pull/689) feat(vorstand): GV listet die Umlaufbeschlüsse seit der letzten GV
- 12.12.2026 [#690](https://github.com/lautor80/Homeprojekt/pull/690) Top-Konten: fester Name „Einnahmen Platz 1“ im Katalog
- 12.12.2026 [#694](https://github.com/lautor80/Homeprojekt/pull/694) feat(vorstand): Umlaufbeschlüsse in der GV nur optional
- 12.12.2026 [#695](https://github.com/lautor80/Homeprojekt/pull/695) Vorstandssitzungen: Jahresauswahl nur mit Beschlüssen, Kennzahlen einheitlich groß (#691)
- 12.12.2026 [#696](https://github.com/lautor80/Homeprojekt/pull/696) Protokoll-PDF: Folien und Bilder beim jeweiligen TOP
- 12.12.2026 [#701](https://github.com/lautor80/Homeprojekt/pull/701) Suche erweitert (#693) und Projekt im Vorstand Stufe 1+2 (#692)
- 12.12.2026 [#705](https://github.com/lautor80/Homeprojekt/pull/705) Umlaufbeschluss: einstimmig oder Mehrheit je Umlauf (#689)
- 12.12.2026 [#706](https://github.com/lautor80/Homeprojekt/pull/706) Projekt im Vorstand Stufe 3–5: Plan/Ist, Dokumente, Projektbericht, interaktives Gantt (#692)
- 12.12.2026 [#709](https://github.com/lautor80/Homeprojekt/pull/709) Auswertungen als Ablauf L1: freie Leinwand im Designer (#704)
- 12.12.2026 [#710](https://github.com/lautor80/Homeprojekt/pull/710) Auswertungen als Ablauf L2: Verbindungen ziehen mit Prüfung, Feldhaken (#704)
- 12.12.2026 [#711](https://github.com/lautor80/Homeprojekt/pull/711) Auswertungen als Ablauf, Stufe L3: Ergebnis Liste (#704)
- 12.12.2026 [#712](https://github.com/lautor80/Homeprojekt/pull/712) Auswertungen: Knoten entfernen, mehrere Ergebnisse, Zweige, Gruppenauswahl (#704)
- 13.12.2026 [#714](https://github.com/lautor80/Homeprojekt/pull/714) Vorstand: Zuständigkeiten – Ressorts, Vertretung und Betragsgrenzen (#687)
- 13.12.2026 [#716](https://github.com/lautor80/Homeprojekt/pull/716) feat(vorstand): Bild direkt in der Folie hochladen, Ablage in Immich
- 13.12.2026 [#717](https://github.com/lautor80/Homeprojekt/pull/717) Checklisten: Dokumente und Links, Aufgaben aus Checklistenpunkten, jährliche Pflichttermine (#713, #688)
- 13.12.2026 [#718](https://github.com/lautor80/Homeprojekt/pull/718) Veröffentlichen: Beiträge mit Vier-Augen-Freigabe und Übertragung nach WordPress (#697)
- 13.12.2026 [#719](https://github.com/lautor80/Homeprojekt/pull/719) Checklisten: drei Bereiche und Ressort; Geschäftsordnung mit gepflegten Betragsgrenzen (#687)
- 13.12.2026 [#720](https://github.com/lautor80/Homeprojekt/pull/720) Neue Aufgabe: Checkliste oder Checklistenpunkt wählen, Schritte und Anhänge übernehmen
- 13.12.2026 [#721](https://github.com/lautor80/Homeprojekt/pull/721) Förderanträge aus Projekten als vorbefüllte Word-Datei
- 13.12.2026 [#722](https://github.com/lautor80/Homeprojekt/pull/722) Vereinshomepage: Termine, Mitmachen, Mannschaftsergebnisse und Sponsoren aus dem Portal (#640)
- 13.12.2026 [#723](https://github.com/lautor80/Homeprojekt/pull/723) Vereinshandbuch mit Notfallplan, Notfallseite und Aushang
- 13.12.2026 [#724](https://github.com/lautor80/Homeprojekt/pull/724) Eigene Layouts in „Zur Folie“ und Sammelkorb, Fotos aus Immich wählen
- 13.12.2026 [#725](https://github.com/lautor80/Homeprojekt/pull/725) Veröffentlichen: Kanal Facebook-Seite (#698)
- 13.12.2026 [#726](https://github.com/lautor80/Homeprojekt/pull/726) Hallenrechnungen: Sammelversand per E-Mail als Job, Einstellungen in Fachkapiteln (#680)
- 13.12.2026 [#727](https://github.com/lautor80/Homeprojekt/pull/727) Spielberichte: Auswärtsspiele schreibgeschützt aus nuLiga übernehmen
- 13.12.2026 [#728](https://github.com/lautor80/Homeprojekt/pull/728) Hallenabrechnung nur eigene Spieler, keine Jugend; nuLiga-Doppel richtig lesen
- 13.12.2026 [#729](https://github.com/lautor80/Homeprojekt/pull/729) Rechnungen ohne Hallenbuchung: Hauptzahler je Person („Rechnung an“)
- 13.12.2026 [#730](https://github.com/lautor80/Homeprojekt/pull/730) Kontrolle Winterhallenrunde: Einsätze je Spieler und je Spieltag, Druck und Excel
- 13.12.2026 [#731](https://github.com/lautor80/Homeprojekt/pull/731) Winterhallenrunde: eigene Mannschaften trotz „e.V.“ im Vereinsnamen, Spieltage ohne Spielbericht sichtbar

**Fehlerbehebung**

- 07.12.2026 [#520](https://github.com/lautor80/Homeprojekt/pull/520) T-Konten: Summe ohne Saldo, Summen auf gleicher Höhe
- 07.12.2026 [#524](https://github.com/lautor80/Homeprojekt/pull/524) Prüfung 07.12.2026: Rest-Abo fest und einmalig, Abrechnung nach dem Spieltermin, Sperre über den Zahler, Gruppen bis zum Austritt
- 07.12.2026 [#528](https://github.com/lautor80/Homeprojekt/pull/528) FI-Belege: freier Zeitraum – „Datum im Format JJJJ-MM-TT“ behoben
- 07.12.2026 [#529](https://github.com/lautor80/Homeprojekt/pull/529) FI: Rechnungsbezug unabhängig vom Erlöskonto, Kontierungsvorschlag je Erlöskonto
- 07.12.2026 [#533](https://github.com/lautor80/Homeprojekt/pull/533) FI: Hallenrechnung nur an 8003 und 8009 anbieten
- 07.12.2026 [#538](https://github.com/lautor80/Homeprojekt/pull/538) Medenspiel-Anmeldung: namentliche Meldung der Konkurrenz
- 07.12.2026 [#550](https://github.com/lautor80/Homeprojekt/pull/550) Vereinsübersicht: Rohertrag Clubhaus, Einzahlungen, Schlüssel-Rückforderung und Benutzer-Diagramm berichtigt
- 08.12.2026 [#570](https://github.com/lautor80/Homeprojekt/pull/570) Vorstand: Schrittname im Verlauf nicht doppelt anzeigen

### Euroflex

**Neu und geändert**

- 07.12.2026 [#523](https://github.com/lautor80/Homeprojekt/pull/523) Posteingang: in Paperless abgelegte Dateien im Portal löschen
- 07.12.2026 [#525](https://github.com/lautor80/Homeprojekt/pull/525) Posteingang: Originale aufgeteilter PDFs mit den Teilen im Portal löschen

### Vermietung

**Neu und geändert**

- 07.12.2026 [#549](https://github.com/lautor80/Homeprojekt/pull/549) Vermietung: Kostenbeleg per Drag&Drop nach Paperless

### Portalbasis

**Neu und geändert**

- 07.12.2026 [#518](https://github.com/lautor80/Homeprojekt/pull/518) Claude-Verbrauch je API-Schlüssel in den Einstellungen (je Anwendung getrennt)
- 07.12.2026 [#519](https://github.com/lautor80/Homeprojekt/pull/519) Claude-Verbrauch: Kosten in USD und geschätztes Guthaben
- 07.12.2026 [#534](https://github.com/lautor80/Homeprojekt/pull/534) Kalender: Links in der Beschreibung anklickbar
- 07.12.2026 [#540](https://github.com/lautor80/Homeprojekt/pull/540) Versionsübersicht seit Start (docs/versionen.md) und Version in der Kopfzeile
- 07.12.2026 [#542](https://github.com/lautor80/Homeprojekt/pull/542) Versionshistorie automatisch nachführen
- 07.12.2026 [#544](https://github.com/lautor80/Homeprojekt/pull/544) Benutzermenü: Version immer anzeigen, Dialog „Versionen“ mit neuen Apps
- 07.12.2026 [#546](https://github.com/lautor80/Homeprojekt/pull/546) Jobs nach Kategorien Finanzen, Mitglieder und System gliedern
- 07.12.2026 [#551](https://github.com/lautor80/Homeprojekt/pull/551) Auslieferung gepackt, Zwischenspeicher der Oberfläche berichtigt
- 07.12.2026 [#554](https://github.com/lautor80/Homeprojekt/pull/554) Browser-Tests in der CI: Anmeldung und jede feste Seite im Browser öffnen
- 07.12.2026 [#556](https://github.com/lautor80/Homeprojekt/pull/556) Seiten der Apps nachladen, Seitenrahmen mit Fehlerabfang
- 07.12.2026 [#557](https://github.com/lautor80/Homeprojekt/pull/557) Dokumentation aufgeteilt: je Funktion eine Datei unter docs/, README als Einstieg
- 08.12.2026 [#573](https://github.com/lautor80/Homeprojekt/pull/573) Startseite: alle Benachrichtigungen als gelesen markieren
- 08.12.2026 [#575](https://github.com/lautor80/Homeprojekt/pull/575) Tabellen: Filter und Sortierung überall, Stand in der Variante
- 08.12.2026 [#577](https://github.com/lautor80/Homeprojekt/pull/577) Oberfläche: kompakte Dichte am Rechner mit Maus
- 08.12.2026 [#579](https://github.com/lautor80/Homeprojekt/pull/579) Oberfläche: Dialoge auf dem Handy im Vollbild
- 08.12.2026 [#581](https://github.com/lautor80/Homeprojekt/pull/581) Oberfläche: Startpaket halbiert (Kapitel, öffentliche Seiten, Administration nachladen)
- 08.12.2026 [#584](https://github.com/lautor80/Homeprojekt/pull/584) Oberfläche: Tabellen auf Tablet und Handy als Karten
- 08.12.2026 [#594](https://github.com/lautor80/Homeprojekt/pull/594) Tabellen: Zeilenhöhe wächst mit umbrechendem Text
- 08.12.2026 [#595](https://github.com/lautor80/Homeprojekt/pull/595) Saisonale Gestaltung: Jahreszeiten und Weihnachten in Kopf und Startseite
- 08.12.2026 [#597](https://github.com/lautor80/Homeprojekt/pull/597) Hilfe und Neuigkeiten: Erklärvideos je App und „Was ist neu“
- 08.12.2026 [#598](https://github.com/lautor80/Homeprojekt/pull/598) Zwei-Faktor-Anmeldung (freiwillig) und Kleinkram aus der Portal-Prüfung
- 08.12.2026 [#600](https://github.com/lautor80/Homeprojekt/pull/600) Ablauf-Tests im Browser und Hauptaktion bleibt sichtbar
- 08.12.2026 [#605](https://github.com/lautor80/Homeprojekt/pull/605) Saisonale Gestaltung: drei Motive je Zeitraum, Nikolaus, Christkind, Silvester
- 09.12.2026 [#603](https://github.com/lautor80/Homeprojekt/pull/603) Hilfe präsenter: Fragezeichen in der Kopfzeile, Hinweis beim ersten Öffnen, Startseite, PDF-Anleitungen
- 09.12.2026 [#606](https://github.com/lautor80/Homeprojekt/pull/606) feat(funktionen): Zeitraum je App – Mannschaftsmeldung nur vom 01.11. bis 12.12.
- 09.12.2026 [#609](https://github.com/lautor80/Homeprojekt/pull/609) Was ist neu: Glocke leuchtet rot, PDF an Neuigkeiten
- 09.12.2026 [#610](https://github.com/lautor80/Homeprojekt/pull/610) Claude-Verbrauch: Diagramm mit Zeitleiste nach Tag, Monat und Jahr
- 09.12.2026 [#611](https://github.com/lautor80/Homeprojekt/pull/611) Benutzerliste: Tabellen mit automatischer Zeilenzahl zeigen wieder alle Zeilen
- 09.12.2026 [#612](https://github.com/lautor80/Homeprojekt/pull/612) Hilfe: Massenupload für Videos und PDFs, Zuordnung zu Apps in der Tabelle, API-Schlüssel der Basis
- 09.12.2026 [#621](https://github.com/lautor80/Homeprojekt/pull/621) Nur ein Rollbereich je Seite: Lichterkette und Reiter ohne zusätzliche Scrollbars
- 09.12.2026 [#627](https://github.com/lautor80/Homeprojekt/pull/627) Hilfe: Video und PDF-Anleitung getrennt, PDF im schließbaren Dialog statt neuem Tab
- 09.12.2026 [#628](https://github.com/lautor80/Homeprojekt/pull/628) Hilfe: eigener Bereich „Vereinsdokumente“
- 09.12.2026 [#629](https://github.com/lautor80/Homeprojekt/pull/629) Hallenabrechnung: nur noch Liste und Objekt rollen, die Seite nicht mehr
- 09.12.2026 [#630](https://github.com/lautor80/Homeprojekt/pull/630) Hilfe und Videos im Kalenderformat, Einträge einzeln ausblenden, Statistik nach „Zuletzt“
- 10.12.2026 [#636](https://github.com/lautor80/Homeprojekt/pull/636) Abhängigkeiten: postgres.js 4.2 und UI5 2.29 übernehmen
- 10.12.2026 [#638](https://github.com/lautor80/Homeprojekt/pull/638) docs: Konzept Dateiablage (Paperless + Dateiordner)
- 11.12.2026 [#649](https://github.com/lautor80/Homeprojekt/pull/649) Tabellenansicht: Baum Schema → Bereich → App → Tabelle (#641)
- 11.12.2026 [#650](https://github.com/lautor80/Homeprojekt/pull/650) Startseite: Vorname, Navigation per Kacheln, Suche, gelesen bleibt gelesen (#646)
- 11.12.2026 [#653](https://github.com/lautor80/Homeprojekt/pull/653) Tabellenansicht: Beziehungsgrafik mit Datensatz-Fluss (#641 Teil 2)
- 11.12.2026 [#658](https://github.com/lautor80/Homeprojekt/pull/658) Konzept: Auswertungen über verknüpfte Tabellen (#656)
- 11.12.2026 [#675](https://github.com/lautor80/Homeprojekt/pull/675) Suche in der Kopfzeile links der Glocke (#671)
- 12.12.2026 [#682](https://github.com/lautor80/Homeprojekt/pull/682) Saisonale Gestaltung: zwölf Banner fürs Tennisjahr
- 12.12.2026 [#683](https://github.com/lautor80/Homeprojekt/pull/683) PDF-Vorschau auf Handy und Tablet: Seiten mit pdf.js zeichnen
- 12.12.2026 [#685](https://github.com/lautor80/Homeprojekt/pull/685) Hauptadministrator wird nie ersetzt, Notfallhandbuch; Livesuche in TOP-Namensfeldern (#667)
- 12.12.2026 [#700](https://github.com/lautor80/Homeprojekt/pull/700) Konzept: Veröffentlichen aus dem Portal (Homepage, Facebook, Instagram)
- 12.12.2026 [#702](https://github.com/lautor80/Homeprojekt/pull/702) docs(tco): Antworten von Torsten ins Konzept Veröffentlichen eingearbeitet
- 12.12.2026 [#703](https://github.com/lautor80/Homeprojekt/pull/703) Handy: Seitentitel über volle Breite, Kennzahlen im Kopf als sauberes Raster
- 12.12.2026 [#707](https://github.com/lautor80/Homeprojekt/pull/707) Doku Umlaufbeschluss: nur der Vorstand stimmt ab
- 12.12.2026 [#708](https://github.com/lautor80/Homeprojekt/pull/708) Konzept #704: Auswertungen als Ablauf (Workflow-Editor)
- 13.12.2026 [#637](https://github.com/lautor80/Homeprojekt/pull/637) build(deps-dev): Bump vite from 8.3.6 to 8.3.8 in the klein group

**Fehlerbehebung**

- 07.12.2026 [#522](https://github.com/lautor80/Homeprojekt/pull/522) Claude-Verbrauch: heutigen Tag mitzählen (Stunden- und Minutenbuckets)
- 07.12.2026 [#552](https://github.com/lautor80/Homeprojekt/pull/552) Sicherung: Ursache im Arbeitsvorrat, hängender Lauf, geprüfte Datenbank-Sicherung
- 07.12.2026 [#560](https://github.com/lautor80/Homeprojekt/pull/560) Dialog „Versionen“: nach einem Update neu laden statt Fehlermeldung
- 08.12.2026 [#565](https://github.com/lautor80/Homeprojekt/pull/565) Änderungshistorie: nur Anwendungen zeigen, für die der Benutzer berechtigt ist
- 08.12.2026 [#572](https://github.com/lautor80/Homeprojekt/pull/572) Test Änderungsbelege: Schema miete nach dem Test entfernen (CI main rot)

## Version 0.5

30.11.2026 – 06.12.2026 · KW 49 · 75 Änderungen

Schwerpunkte: TC Oberthal 65 · Euroflex 5 · Portalbasis 5

**Neue Apps:** Spielpartner finden (`/tco/spielpartner`, [#446](https://github.com/lautor80/Homeprojekt/pull/446)) · Prozesslandschaft (`/tco/prozesslandschaft`, [#453](https://github.com/lautor80/Homeprojekt/pull/453)) · Meine Arbeitsstunden (`/tco/meine-arbeitsstunden`, [#467](https://github.com/lautor80/Homeprojekt/pull/467)) · Arbeitsstunden (`/tco/arbeitsstunden`, [#467](https://github.com/lautor80/Homeprojekt/pull/467)) · Geburtstage und Jubiläen (`/tco/jubilaeen`, [#467](https://github.com/lautor80/Homeprojekt/pull/467)) · Datenauskunft (`/tco/datenauskunft`, [#467](https://github.com/lautor80/Homeprojekt/pull/467)) · Inventar (`/tco/inventar`, [#467](https://github.com/lautor80/Homeprojekt/pull/467)) · Sponsoren (`/tco/sponsoren`, [#467](https://github.com/lautor80/Homeprojekt/pull/467)) · Eigene Werte (`/tco/eigene-werte`, [#481](https://github.com/lautor80/Homeprojekt/pull/481)) · Diagramm-Baukasten (`/tco/diagramm-baukasten`, [#482](https://github.com/lautor80/Homeprojekt/pull/482)) · nuLiga-Austritte (`/tco/nuliga-austritte`, [#493](https://github.com/lautor80/Homeprojekt/pull/493))

### TC Oberthal

**Neu und geändert**

- 30.11.2026 [#439](https://github.com/lautor80/Homeprojekt/pull/439) Jugendtraining: Kalenderprüfung der abgerechneten Stunden
- 30.11.2026 [#440](https://github.com/lautor80/Homeprojekt/pull/440) Bankimport: Aufteilung aus den Rechnungspositionen vorbelegen
- 30.11.2026 [#442](https://github.com/lautor80/Homeprojekt/pull/442) FI-Belege: T-Konten als Anzeigeoption und Absprung je Buchung
- 30.11.2026 [#443](https://github.com/lautor80/Homeprojekt/pull/443) FI-Belege: T-Konto der Buchung als Buchungssatz
- 30.11.2026 [#444](https://github.com/lautor80/Homeprojekt/pull/444) Sollstellung: nicht abgerechnete Beiträge des Vormonats nachholen
- 01.12.2026 [#446](https://github.com/lautor80/Homeprojekt/pull/446) Spielpartner finden: neue App in „Mein Bereich“
- 01.12.2026 [#447](https://github.com/lautor80/Homeprojekt/pull/447) Spielpartner finden: eigenes Gesuch ändern
- 01.12.2026 [#448](https://github.com/lautor80/Homeprojekt/pull/448) Spielpartner finden: Terminwahl im Tageskalender, Einstellungen der Plätze
- 01.12.2026 [#453](https://github.com/lautor80/Homeprojekt/pull/453) Prozesslandschaft als U-Bahnplan im neuen Menüordner „Vorstand“
- 01.12.2026 [#456](https://github.com/lautor80/Homeprojekt/pull/456) Prozesslandschaft: Bahnhöfe Mitglieder und Hallenbucher im Zentrum, Erklärung und Checkliste je Punkt
- 02.12.2026 [#458](https://github.com/lautor80/Homeprojekt/pull/458) Auto-Zuordnung: erwartete Beträge je Tag und Person
- 03.12.2026 [#461](https://github.com/lautor80/Homeprojekt/pull/461) Spielpartner finden: Enddatum eines Gesuchs frei wählbar, höchstens 6 Monate
- 03.12.2026 [#467](https://github.com/lautor80/Homeprojekt/pull/467) TC Oberthal: Inventar, Jubiläen, Sponsoren, Arbeitsstunden, Datenauskunft (Sammel-PR)
- 04.12.2026 [#469](https://github.com/lautor80/Homeprojekt/pull/469) Geburtstage: alle Geburtstage und Glückwunsch per E-Mail
- 04.12.2026 [#470](https://github.com/lautor80/Homeprojekt/pull/470) Vorstandssitzungen: Generalversammlung (Tagesordnung, Checkliste, Ehrungen, terminierte Einladung)
- 04.12.2026 [#471](https://github.com/lautor80/Homeprojekt/pull/471) Glückwünsche: Ansprache für Erwachsene schlichter und nach Alter
- 04.12.2026 [#472](https://github.com/lautor80/Homeprojekt/pull/472) Geburtstage: je Mitglied „Glückwunsch erwünscht“ in der Liste pflegbar
- 04.12.2026 [#475](https://github.com/lautor80/Homeprojekt/pull/475) Paperless-Qualifizierung direkt beim Upload anstoßen
- 04.12.2026 [#477](https://github.com/lautor80/Homeprojekt/pull/477) Vorstandssitzungen: „Folie generieren“ aus einem Tagesordnungspunkt
- 04.12.2026 [#478](https://github.com/lautor80/Homeprojekt/pull/478) Vorstandssitzungen: Eintragsart „Folie“ mit 10 Layouts, Pflegemaske und Voransicht
- 04.12.2026 [#479](https://github.com/lautor80/Homeprojekt/pull/479) Folien: Reihenfolge, Kombi-Diagramme, „Zur Folie“ an jedem Diagramm
- 05.12.2026 [#480](https://github.com/lautor80/Homeprojekt/pull/480) Folien in Vorstandssitzungen: Layouts L11–L24
- 05.12.2026 [#481](https://github.com/lautor80/Homeprojekt/pull/481) Eigene Werte: Kennzahlen, Diagramme und Tabellen aus freigegebenen Tabellen
- 05.12.2026 [#482](https://github.com/lautor80/Homeprojekt/pull/482) Diagramm-Baukasten: eigene Diagramme aus Reihen, Auf Folie, Aus Excel einfügen
- 05.12.2026 [#484](https://github.com/lautor80/Homeprojekt/pull/484) Einnahmen und Ausgaben in Präsentationen: Kennzahlen, Karte Geldkonten, Top 5 Konten
- 05.12.2026 [#487](https://github.com/lautor80/Homeprojekt/pull/487) Medenspiele aus nuLiga: Kalender und Platzsperren
- 05.12.2026 [#488](https://github.com/lautor80/Homeprojekt/pull/488) Folien: gestapelte Säulen für Festwerte-Diagramme
- 06.12.2026 [#489](https://github.com/lautor80/Homeprojekt/pull/489) Spielbericht: Foto übernehmen, Erfassungsbogen, nuLiga-Lesezeichen, Doppel nach Einzelpositionen
- 06.12.2026 [#490](https://github.com/lautor80/Homeprojekt/pull/490) Spielberichte: Ablauf Mannschaftsführer → Sportwart → nuLiga, Sammellauf
- 06.12.2026 [#491](https://github.com/lautor80/Homeprojekt/pull/491) nuLiga-Job: Spieler aller beteiligten Mannschaften für Spielberichte
- 06.12.2026 [#493](https://github.com/lautor80/Homeprojekt/pull/493) nuLiga-Austritte: Ausgetretene einmal im Jahr gesammelt in nuLiga entfernen
- 06.12.2026 [#494](https://github.com/lautor80/Homeprojekt/pull/494) nuLiga-Job: ganzes Jahr importieren, Sperre nur Sommer und Plätze 1–5
- 06.12.2026 [#495](https://github.com/lautor80/Homeprojekt/pull/495) Spielbericht: PDF per E-Mail an den Gast
- 06.12.2026 [#496](https://github.com/lautor80/Homeprojekt/pull/496) nuLiga-Job: Spiele des laufenden Monats für Spielberichte
- 06.12.2026 [#498](https://github.com/lautor80/Homeprojekt/pull/498) Mitgliedergruppen: Rolle in der Gruppe nur aus Werteliste
- 06.12.2026 [#499](https://github.com/lautor80/Homeprojekt/pull/499) Rollenabgleich: Rolle „Mannschaftsführer“ nach Gruppenzuordnung
- 06.12.2026 [#500](https://github.com/lautor80/Homeprojekt/pull/500) Hallenabrechnung: Sonstige Produkte (ab 400) in der manuellen Erfassung
- 06.12.2026 [#506](https://github.com/lautor80/Homeprojekt/pull/506) Spielbericht: Spieler über Namen suchen, vergebene fallen weg
- 06.12.2026 [#507](https://github.com/lautor80/Homeprojekt/pull/507) Spielberichte: Format aus Mannschaftsmeldung, alle Spieltage, kommende zuerst
- 06.12.2026 [#510](https://github.com/lautor80/Homeprojekt/pull/510) Gruppenrollen geschlechtsneutral: MannschaftsführerIn statt Doppelformen
- 06.12.2026 [#511](https://github.com/lautor80/Homeprojekt/pull/511) nuLiga: alle Spiele, Gruppen lernen, Mannschaftsführer, Meldelisten-PDF
- 06.12.2026 [#515](https://github.com/lautor80/Homeprojekt/pull/515) nuLiga-Sammellauf: Berichte direkt aus dem Portal holen
- 06.12.2026 [#516](https://github.com/lautor80/Homeprojekt/pull/516) Spielbericht: Knöpfe umbenannt, Kamera oder Galerie wählbar

**Fehlerbehebung**

- 30.11.2026 [#445](https://github.com/lautor80/Homeprojekt/pull/445) Mannschaftsmeldung/Anmeldematrix: Altersklassen nach dem Alter im Jahr der Saison
- 01.12.2026 [#449](https://github.com/lautor80/Homeprojekt/pull/449) Sollstellung: Familienbeitrag nur einmal je Familie, Live-Filter nach Mitglied
- 01.12.2026 [#450](https://github.com/lautor80/Homeprojekt/pull/450) FI-Belege: Saldo von Aufwands- und Erlöskonten nur für den gewählten Zeitraum
- 01.12.2026 [#451](https://github.com/lautor80/Homeprojekt/pull/451) Bankimport: gewählten Beleg beim nächsten Umsatz nicht mehr anbieten
- 01.12.2026 [#452](https://github.com/lautor80/Homeprojekt/pull/452) Jugendtraining: Spalte „Beleg“ der Trainerübersicht mehrzeilig
- 02.12.2026 [#457](https://github.com/lautor80/Homeprojekt/pull/457) Bankimport: SumUp-Gebühr wird abgezogen (8005 = Einzahlung + Gebühr)
- 04.12.2026 [#468](https://github.com/lautor80/Homeprojekt/pull/468) Vertragsbaum: Person unter den Zahler am Vertrag stellen (Familienbeitrag über andere Person)
- 04.12.2026 [#473](https://github.com/lautor80/Homeprojekt/pull/473) Zahlungsdaten im Arbeitsvorrat: Betrag aus Paperless vorbelegen
- 04.12.2026 [#476](https://github.com/lautor80/Homeprojekt/pull/476) Trainingsplan: Sondertermin mit Training hebt freies Wochenende vor/nach den Ferien auf
- 05.12.2026 [#483](https://github.com/lautor80/Homeprojekt/pull/483) Folien: Deckblatt (L25) im Vereinsorange beim Export der Sitzung
- 06.12.2026 [#492](https://github.com/lautor80/Homeprojekt/pull/492) Spielbericht: Freigabe des Gegners freiwillig
- 06.12.2026 [#497](https://github.com/lautor80/Homeprojekt/pull/497) Mitgliedergruppen: manuelle Pflege hat Vorrang vor dem Regelwerk
- 06.12.2026 [#501](https://github.com/lautor80/Homeprojekt/pull/501) Spielbericht: Match-Punkte Einzel 2, Doppel 3 (wie nuLiga)
- 06.12.2026 [#503](https://github.com/lautor80/Homeprojekt/pull/503) Spielbericht-PDF im Dialog mit Drucken, Teilen und Schließen
- 06.12.2026 [#504](https://github.com/lautor80/Homeprojekt/pull/504) Meldelisten: alle Spieler aus der nuLiga-Vereinsmeldeliste
- 06.12.2026 [#505](https://github.com/lautor80/Homeprojekt/pull/505) Meldeliste auch bei Jugend- und Mixed-Spieltagen finden
- 06.12.2026 [#508](https://github.com/lautor80/Homeprojekt/pull/508) Spielbericht: Doppelpartner untereinander
- 06.12.2026 [#509](https://github.com/lautor80/Homeprojekt/pull/509) Spielbericht: Aufstellungsfehler nur als Hinweis
- 06.12.2026 [#512](https://github.com/lautor80/Homeprojekt/pull/512) nuLiga-Abgleich: Mannschaftsführer als MannschaftsführerIn (Nachzug zu #510/#511)
- 06.12.2026 [#513](https://github.com/lautor80/Homeprojekt/pull/513) Spielbericht: Doppel-Position ohne Einzel, Live-Filter der Namen, PDF-Upload
- 06.12.2026 [#514](https://github.com/lautor80/Homeprojekt/pull/514) Spielbericht: Doppel-Position nach Rang unter allen Spielern der Seite
- 06.12.2026 [#517](https://github.com/lautor80/Homeprojekt/pull/517) Spielberichte: Spieltage aufsteigend nach Datum

### Euroflex

**Neu und geändert**

- 01.12.2026 [#455](https://github.com/lautor80/Homeprojekt/pull/455) Euroflex Maileingang: Absenderregeln, 30 s Pause je Mail, Lauf alle 15 Minuten
- 05.12.2026 [#486](https://github.com/lautor80/Homeprojekt/pull/486) Auftragsliste: Belege in Paperless je Auftrag

**Fehlerbehebung**

- 30.11.2026 [#441](https://github.com/lautor80/Homeprojekt/pull/441) Posteingang: Paperless-Dublette ist kein Fehler mehr
- 01.12.2026 [#454](https://github.com/lautor80/Homeprojekt/pull/454) Auftrag aus Beleg: Kundenpreis in Frachtpreis EK statt VK
- 05.12.2026 [#485](https://github.com/lautor80/Homeprojekt/pull/485) Posteingang: verarbeitete E-Mails verschwinden sofort

### Portalbasis

**Neu und geändert**

- 02.12.2026 [#459](https://github.com/lautor80/Homeprojekt/pull/459) Menü: Präsentationen und Checklisten in den Ordner Vorstand, mit Trennlinie

**Fehlerbehebung**

- 30.11.2026 [#438](https://github.com/lautor80/Homeprojekt/pull/438) Dialogfuß: zweite Knopfzeile nicht mehr abgeschnitten
- 03.12.2026 [#460](https://github.com/lautor80/Homeprojekt/pull/460) Härtung nach außen: Sicherheits-Header, Proxy-Vertrauen, Anmeldesperren
- 05.12.2026 [#474](https://github.com/lautor80/Homeprojekt/pull/474) Filterzeile: Felder füllen ihre Filterbreite, Checkbox fluchtet
- 06.12.2026 [#502](https://github.com/lautor80/Homeprojekt/pull/502) QR-Code öffnet den Spielbericht direkt (auch nach Anmeldung)

## Version 0.4

23.11.2026 – 29.11.2026 · KW 48 · 66 Änderungen

Schwerpunkte: TC Oberthal 48 · Euroflex 11 · Vermietung 1 · WCA Zeitenkontrolle 2 · Portalbasis 4

**Neue Apps:** Hallen-Lastschrift (`/tco/hallen-lastschrift`, [#372](https://github.com/lautor80/Homeprojekt/pull/372)) · Spielberichte (`/tco/spielberichte`, [#375](https://github.com/lautor80/Homeprojekt/pull/375)) · Vorstandssitzungen (`/tco/vorstand`, [#377](https://github.com/lautor80/Homeprojekt/pull/377)) · Mannschaftsmeldung (`/tco/mannschaftsmeldung`, [#378](https://github.com/lautor80/Homeprojekt/pull/378)) · Anmeldematrix (`/tco/anmeldematrix`, [#378](https://github.com/lautor80/Homeprojekt/pull/378)) · Altersklassen Folgejahr (`/tco/altersklassen`, [#428](https://github.com/lautor80/Homeprojekt/pull/428)) · Trainingsplan (`/tco/trainingsplan`, [#436](https://github.com/lautor80/Homeprojekt/pull/436)) · Trainingsplan (`/tco/mein-trainingsplan`, [#437](https://github.com/lautor80/Homeprojekt/pull/437))

### TC Oberthal

**Neu und geändert**

- 23.11.2026 [#371](https://github.com/lautor80/Homeprojekt/pull/371) Weitergegebene Links nutzen die eingestellte Portal-Adresse
- 23.11.2026 [#372](https://github.com/lautor80/Homeprojekt/pull/372) Hallenrechnungen per SEPA-Lastschrift (Mitglieder und Hallenbucher)
- 23.11.2026 [#375](https://github.com/lautor80/Homeprojekt/pull/375) Sport: Spielberichte nach DTB-Formular mit Import aus STB.LIGA.NU
- 23.11.2026 [#377](https://github.com/lautor80/Homeprojekt/pull/377) Vorstandssitzungen: Protokolle mit Veranstaltung, Anlagen und Markdown-Import
- 23.11.2026 [#378](https://github.com/lautor80/Homeprojekt/pull/378) Mannschaftsmeldung mit Anmeldematrix je Saison
- 23.11.2026 [#379](https://github.com/lautor80/Homeprojekt/pull/379) Vorstandssitzungen: Formatierung im Protokoll und Links als Anlage
- 24.11.2026 [#382](https://github.com/lautor80/Homeprojekt/pull/382) Vorstandssitzungen: Formatierung direkt beim Schreiben
- 24.11.2026 [#383](https://github.com/lautor80/Homeprojekt/pull/383) Anmeldematrix: nur Mannschaften, denen die Person zugeordnet ist
- 24.11.2026 [#386](https://github.com/lautor80/Homeprojekt/pull/386) Gruppen: Selbsteintrag nur für Berechtigungsgruppen (Vorstand)
- 25.11.2026 [#390](https://github.com/lautor80/Homeprojekt/pull/390) Vorstand: Themenparkplatz
- 25.11.2026 [#391](https://github.com/lautor80/Homeprojekt/pull/391) Mitglieder: Beitragswechsel und Jugendtraining mit Freigabe durch den Vorstand
- 25.11.2026 [#392](https://github.com/lautor80/Homeprojekt/pull/392) Vorstand: TOP parken/aufnehmen, Tagesordnung rollt im eigenen Rahmen
- 25.11.2026 [#393](https://github.com/lautor80/Homeprojekt/pull/393) Themenparkplatz: Feld „Thema“ volle Breite, höhere Zeilen
- 25.11.2026 [#394](https://github.com/lautor80/Homeprojekt/pull/394) Vorstandssitzungen: Verlauf eines Themas über mehrere Sitzungen
- 25.11.2026 [#396](https://github.com/lautor80/Homeprojekt/pull/396) Themenparkplatz: Anzahl in der Übersicht, Symbol orange/rot nach Frist
- 26.11.2026 [#397](https://github.com/lautor80/Homeprojekt/pull/397) Protokolltexte: Textfarben und Markierung; normale Schrift in Reitern
- 26.11.2026 [#411](https://github.com/lautor80/Homeprojekt/pull/411) Gruppe „Vorstand“ nur durch Kassenwart oder Präsident; Leiste im Vertragsbaum eingerückt
- 27.11.2026 [#417](https://github.com/lautor80/Homeprojekt/pull/417) Platzverwaltung: einzelne Termine eines Abos stornieren
- 27.11.2026 [#419](https://github.com/lautor80/Homeprojekt/pull/419) Schnuppertraining: angefangen, Vertragsangebot und durchgängiger Prozess bis zum Mitglied
- 27.11.2026 [#421](https://github.com/lautor80/Homeprojekt/pull/421) Mitgliedsanträge: Inhalt verschickter Vertragsangebote ansehen
- 28.11.2026 [#422](https://github.com/lautor80/Homeprojekt/pull/422) Vereinsübersicht: Jahr der Mitgliederentwicklung wählbar
- 28.11.2026 [#423](https://github.com/lautor80/Homeprojekt/pull/423) TCO: Vertragsangebot ansehen wie bei der Person und korrigieren
- 28.11.2026 [#424](https://github.com/lautor80/Homeprojekt/pull/424) Vereinsübersicht: Zehnjahresdiagramm der Mitglieder mit Folgejahr
- 28.11.2026 [#425](https://github.com/lautor80/Homeprojekt/pull/425) TCO: Vertragsangebot – Umstellung bestehender Mitglieder
- 29.11.2026 [#427](https://github.com/lautor80/Homeprojekt/pull/427) Mitglieder-Analyse: nach Spalten sortieren (Klick auf den Spaltenkopf), Spalte Jahrgang
- 29.11.2026 [#428](https://github.com/lautor80/Homeprojekt/pull/428) Jugend: Altersklassen Folgejahr (Mitgliedergruppen mit Alter im Folgejahr)
- 29.11.2026 [#429](https://github.com/lautor80/Homeprojekt/pull/429) Mitgliedsantrag: bestehendes Mitglied ist Warnung statt Sperre
- 29.11.2026 [#430](https://github.com/lautor80/Homeprojekt/pull/430) Altersklassen Folgejahr: gemeldete Mitglieder von der Planung ausnehmen
- 29.11.2026 [#436](https://github.com/lautor80/Homeprojekt/pull/436) Jugend: Trainingsplan als Jahreskalender im TCO-Layout
- 29.11.2026 [#437](https://github.com/lautor80/Homeprojekt/pull/437) Mein Bereich: Trainingsplan ansehen und als PDF herunterladen

**Fehlerbehebung**

- 23.11.2026 [#373](https://github.com/lautor80/Homeprojekt/pull/373) Bankimport: Abgleich zuerst nach Zahler
- 23.11.2026 [#381](https://github.com/lautor80/Homeprojekt/pull/381) Vorstandssitzungen: Verantwortliche immer mit Vornamen
- 24.11.2026 [#384](https://github.com/lautor80/Homeprojekt/pull/384) Bankimport: Rechnungs-PDF als Belegvorschlag
- 24.11.2026 [#387](https://github.com/lautor80/Homeprojekt/pull/387) Vorstand: Import von Docmost/Joplin-Exporten
- 24.11.2026 [#388](https://github.com/lautor80/Homeprojekt/pull/388) Vorstand: Sitzungsnummern nach Datum aufsteigend
- 24.11.2026 [#389](https://github.com/lautor80/Homeprojekt/pull/389) Vorstand: Kopfzeile Tagesordnung fixiert
- 25.11.2026 [#395](https://github.com/lautor80/Homeprojekt/pull/395) Vorstandssitzungen: Darstellung des Verlaufs bereinigt
- 26.11.2026 [#403](https://github.com/lautor80/Homeprojekt/pull/403) Mitgliedergruppen: Schloss-Symbol statt Text „locked“
- 27.11.2026 [#413](https://github.com/lautor80/Homeprojekt/pull/413) Telefon: Knopfleisten brechen um, Kartenansicht behält Aktionen, Tabellen ohne Höhenrahmen
- 27.11.2026 [#414](https://github.com/lautor80/Homeprojekt/pull/414) Telefon: Zeilenaktionen ohne seitliches Rollen (Kartenansicht, Aktionsspalte vorn)
- 27.11.2026 [#415](https://github.com/lautor80/Homeprojekt/pull/415) Telefon: zweispaltige Dialoge untereinander, feste Breiten begrenzt, Leisten brechen um
- 27.11.2026 [#416](https://github.com/lautor80/Homeprojekt/pull/416) Telefon: Knöpfe der letzten Tabellenspalte bleiben stehen, Tabellen eingerahmt, kleine Raster
- 27.11.2026 [#418](https://github.com/lautor80/Homeprojekt/pull/418) Platzverwaltung → Belegung: gewählter Tag und Anzeige passen zusammen
- 27.11.2026 [#420](https://github.com/lautor80/Homeprojekt/pull/420) Platz buchen: einzeln stornierter Abo-Termin ist wieder frei
- 29.11.2026 [#385](https://github.com/lautor80/Homeprojekt/pull/385) Bankabgleich: Rechnungsnummer vor Zahler
- 29.11.2026 [#432](https://github.com/lautor80/Homeprojekt/pull/432) Mitgliedsantrag: Dublette ohne Geburtsdatum erkennen, Familie im Ausdruck
- 29.11.2026 [#433](https://github.com/lautor80/Homeprojekt/pull/433) Altersklassen Folgejahr: Ankreuzfelder erklären, Position beim Ändern halten
- 29.11.2026 [#434](https://github.com/lautor80/Homeprojekt/pull/434) Aufnahmebestätigung: Familienmitglieder über Familienverknüpfung aufführen

### Euroflex

**Neu und geändert**

- 23.11.2026 [#380](https://github.com/lautor80/Homeprojekt/pull/380) Euroflex: Rechnung korrigieren (Auftrag wieder öffnen, gleiche Rechnungsnummer)
- 26.11.2026 [#400](https://github.com/lautor80/Homeprojekt/pull/400) Transport: Ladenummer aus Auftragsnr. Kunde übernehmen
- 26.11.2026 [#401](https://github.com/lautor80/Homeprojekt/pull/401) Versenden: Faktura ohne Transportauftrag, weitere Dateien auch mit BCC
- 26.11.2026 [#407](https://github.com/lautor80/Homeprojekt/pull/407) Auftrag: Einzelrechnung direkt im Auftrag erstellen
- 26.11.2026 [#408](https://github.com/lautor80/Homeprojekt/pull/408) Auftragsliste: Dateien per Drag & Drop auf eine Zeile ablegen
- 26.11.2026 [#409](https://github.com/lautor80/Homeprojekt/pull/409) Euroflex Posteingang: Reiter mit Vormerken und Sammelübergabe, Outlook ohne Verschieben
- 26.11.2026 [#412](https://github.com/lautor80/Homeprojekt/pull/412) Euroflex: Auftrag aus Beleg (Frachtaufträge aus PDF/Bild vorbefüllen)
- 28.11.2026 [#426](https://github.com/lautor80/Homeprojekt/pull/426) Posteingang: Eingangsrechnungen prüfen (Firmierung) und aufteilen

**Fehlerbehebung**

- 26.11.2026 [#404](https://github.com/lautor80/Homeprojekt/pull/404) Versenden: beim Auftrag Rechnung nie vorausgewählt
- 26.11.2026 [#405](https://github.com/lautor80/Homeprojekt/pull/405) Auftrag: Ablagefeld legt auch ohne Bearbeitungsmodus beim Auftrag ab
- 26.11.2026 [#406](https://github.com/lautor80/Homeprojekt/pull/406) Auftrag-Dokumente: Feld „Auftrag“ bei langsamer Paperless-Verarbeitung nachtragen

### Vermietung

**Neu und geändert**

- 29.11.2026 [#435](https://github.com/lautor80/Homeprojekt/pull/435) Vermietung: Abrechnungszeitraum je Jahr mit Start- und Enddatum

### WCA Zeitenkontrolle

**Neu und geändert**

- 26.11.2026 [#398](https://github.com/lautor80/Homeprojekt/pull/398) WCA: Kennzahl Utilization (Billable + PreSales)
- 26.11.2026 [#399](https://github.com/lautor80/Homeprojekt/pull/399) WCA-Regelwerk: R2 entfällt bei AMS-Tickets, ID-Schreibweise gelockert

### Portalbasis

**Neu und geändert**

- 26.11.2026 [#402](https://github.com/lautor80/Homeprojekt/pull/402) Paperless: Berechtigungen je Ablagekontext (Euroflex: admin / Euroflex)
- 29.11.2026 [#376](https://github.com/lautor80/Homeprojekt/pull/376) TC Oberthal: Vereinswappen als Symbol auf dem Home-Bildschirm

**Fehlerbehebung**

- 23.11.2026 [#374](https://github.com/lautor80/Homeprojekt/pull/374) Startseite: Kachel-Kennzahl überdeckt auf dem Handy nicht mehr das Symbol
- 29.11.2026 [#431](https://github.com/lautor80/Homeprojekt/pull/431) Stand neben dem Logo auch bei Bau auf dem Server

## Version 0.3

16.11.2026 – 22.11.2026 · KW 47 · 81 Änderungen

Schwerpunkte: TC Oberthal 34 · Euroflex 31 · Vermietung 7 · WCA Zeitenkontrolle 4 · Portalbasis 5

**Neue Apps:** Mahnwesen (`/tco/mahnwesen`, [#290](https://github.com/lautor80/Homeprojekt/pull/290)) · Rundschreiben (`/tco/rundschreiben`, [#292](https://github.com/lautor80/Homeprojekt/pull/292)) · Zuwendungsbestätigungen (`/tco/zuwendung`, [#293](https://github.com/lautor80/Homeprojekt/pull/293)) · Haushaltsplan (`/tco/haushalt`, [#294](https://github.com/lautor80/Homeprojekt/pull/294)) · Checklisten (`/tco/checklisten`, [#298](https://github.com/lautor80/Homeprojekt/pull/298)) · Projekte (`/tco/projekte`, [#299](https://github.com/lautor80/Homeprojekt/pull/299)) · Meine Zeiten (`/tco/meine-zeiten`, [#303](https://github.com/lautor80/Homeprojekt/pull/303)) · Fanshop (`/tco/fanshop`, [#307](https://github.com/lautor80/Homeprojekt/pull/307)) · Zählerstände (`/tco/zaehler`, [#308](https://github.com/lautor80/Homeprojekt/pull/308)) · Posteingang (`/transport/posteingang`, [#310](https://github.com/lautor80/Homeprojekt/pull/310)) · Übersicht (`/miete/uebersicht`, [#345](https://github.com/lautor80/Homeprojekt/pull/345)) · Mieteinnahmen (`/miete/einnahmen`, [#345](https://github.com/lautor80/Homeprojekt/pull/345)) · Laufende Kosten (`/miete/kosten`, [#345](https://github.com/lautor80/Homeprojekt/pull/345)) · Zähler (`/miete/zaehler`, [#345](https://github.com/lautor80/Homeprojekt/pull/345)) · Nebenkostenabrechnung (`/miete/abrechnung`, [#345](https://github.com/lautor80/Homeprojekt/pull/345)) · Haus und Mieter (`/miete/haus`, [#345](https://github.com/lautor80/Homeprojekt/pull/345)) · Turniere (`/tco/turniere`, [#356](https://github.com/lautor80/Homeprojekt/pull/356)) · Jobs (`/admin/jobs`, [#358](https://github.com/lautor80/Homeprojekt/pull/358)) · Zeitenkontrolle (`/wca`, [#359](https://github.com/lautor80/Homeprojekt/pull/359)) · Importe (`/wca/importe`, [#359](https://github.com/lautor80/Homeprojekt/pull/359)) · Prüfregeln (`/wca/einstellungen`, [#359](https://github.com/lautor80/Homeprojekt/pull/359))

### TC Oberthal

**Neu und geändert**

- 16.11.2026 [#290](https://github.com/lautor80/Homeprojekt/pull/290) Mahnwesen: Zahlungserinnerung und Mahnlauf, automatisch im Hintergrund
- 16.11.2026 [#292](https://github.com/lautor80/Homeprojekt/pull/292) Rundschreiben: E-Mails an alle Mitglieder oder Mitgliedergruppen mit Versandprotokoll
- 16.11.2026 [#293](https://github.com/lautor80/Homeprojekt/pull/293) Zuwendungsbestätigungen (Spendenbescheinigungen) als PDF
- 16.11.2026 [#294](https://github.com/lautor80/Homeprojekt/pull/294) Haushaltsplan: Budget je Konto mit Vorschlag aus den Vorjahren, Soll-Ist, Liquidität
- 16.11.2026 [#295](https://github.com/lautor80/Homeprojekt/pull/295) Haushaltsplan: Projekte mit Planung, Genehmigung und Simulation
- 16.11.2026 [#296](https://github.com/lautor80/Homeprojekt/pull/296) Haushaltsplan: Kopfzeile der Tabellen bleibt beim Blättern stehen
- 16.11.2026 [#297](https://github.com/lautor80/Homeprojekt/pull/297) Fixierter Tabellenkopf für alle Tabellen des Portals
- 16.11.2026 [#298](https://github.com/lautor80/Homeprojekt/pull/298) Checklisten für Veranstaltungen
- 16.11.2026 [#299](https://github.com/lautor80/Homeprojekt/pull/299) Projekte: App mit Terminplanung (Gantt), Ressourcen, Zeiterfassung und Projektantrag
- 16.11.2026 [#300](https://github.com/lautor80/Homeprojekt/pull/300) Checklisten: Schritte in bis zu fünf Stufen, Fortschritt auf allen Ebenen
- 16.11.2026 [#303](https://github.com/lautor80/Homeprojekt/pull/303) Meine Zeiten als eigene App in „Mein Bereich“; aktuelle Rechnung mit Positionsbaum
- 16.11.2026 [#304](https://github.com/lautor80/Homeprojekt/pull/304) Checklisten: Schritte per Ziehen und Ablegen schachteln
- 16.11.2026 [#307](https://github.com/lautor80/Homeprojekt/pull/307) TC Oberthal: Kachel „Fanshop“ im allgemeinen Bereich (externer Onlineshop)
- 16.11.2026 [#308](https://github.com/lautor80/Homeprojekt/pull/308) TC Oberthal: App „Zählerstände“ – erfassen und grafisch auswerten
- 17.11.2026 [#313](https://github.com/lautor80/Homeprojekt/pull/313) Mahnwesen: Mahnungen in Paperless protokollieren
- 18.11.2026 [#331](https://github.com/lautor80/Homeprojekt/pull/331) Mitglied kann mehreren Benutzern zugeordnet sein
- 18.11.2026 [#332](https://github.com/lautor80/Homeprojekt/pull/332) Haushalt: Hinweis „Budget überschritten“ abwählbar
- 18.11.2026 [#333](https://github.com/lautor80/Homeprojekt/pull/333) Platzverwaltung: Termindetails per Doppelklick, Abo-Reservierungen und EP3-Abos anzeigbar
- 18.11.2026 [#334](https://github.com/lautor80/Homeprojekt/pull/334) Abo-Saison-Verwaltung (Kassenwart) in Platzverwaltung → Abos
- 18.11.2026 [#335](https://github.com/lautor80/Homeprojekt/pull/335) Platzverwaltung → Abos: Filterleiste, Tabelle anpassen und Varianten
- 18.11.2026 [#336](https://github.com/lautor80/Homeprojekt/pull/336) Schnuppertraining: Bericht zum Ausdrucken im TCO-Layout
- 18.11.2026 [#337](https://github.com/lautor80/Homeprojekt/pull/337) Platzverwaltung: Abo-Saison als eigener Reiter neben Abos
- 18.11.2026 [#338](https://github.com/lautor80/Homeprojekt/pull/338) Schnuppertraining: Interessenten-Liste im Querformat drucken
- 19.11.2026 [#356](https://github.com/lautor80/Homeprojekt/pull/356) Turniere: KO mit Nebenrunde, Monats-Gruppenliga und Doppel-Spaßturnier
- 22.11.2026 [#360](https://github.com/lautor80/Homeprojekt/pull/360) Mahnwesen: Buchungssperre für Hallenstunden bis zur Zahlung
- 22.11.2026 [#361](https://github.com/lautor80/Homeprojekt/pull/361) Hallenrechnung: Buchung über mehrere Preisklassen aufgeteilt
- 22.11.2026 [#362](https://github.com/lautor80/Homeprojekt/pull/362) TC Oberthal: Trainingszeiten je Saison und Familienbeitrag bei Teilnehmern
- 22.11.2026 [#364](https://github.com/lautor80/Homeprojekt/pull/364) Finanzen: Ergebnis je Profit-Center mit Diagrammen
- 22.11.2026 [#367](https://github.com/lautor80/Homeprojekt/pull/367) Rundschreiben an Rollen (z. B. Hallennutzer)
- 22.11.2026 [#368](https://github.com/lautor80/Homeprojekt/pull/368) Aushang in der Hallenbuchung (Hinweise mit Bildern)
- 22.11.2026 [#369](https://github.com/lautor80/Homeprojekt/pull/369) EP3-Import: Duplikate storniert übernehmen (Portal führend)

**Fehlerbehebung**

- 17.11.2026 [#322](https://github.com/lautor80/Homeprojekt/pull/322) Mahnwesen: offener Vorschlag nach aktuellem Zahlungsstand
- 20.11.2026 [#357](https://github.com/lautor80/Homeprojekt/pull/357) Kündigung beendet alle Gruppenzuordnungen
- 22.11.2026 [#370](https://github.com/lautor80/Homeprojekt/pull/370) Abo beenden: auch abgerechnete Serien (mit Kommentar)

### Euroflex

**Neu und geändert**

- 16.11.2026 [#301](https://github.com/lautor80/Homeprojekt/pull/301) Euroflex: Logo oben rechts, Rechnung ohne Pfeil, Ablageordner je Benutzer
- 16.11.2026 [#302](https://github.com/lautor80/Homeprojekt/pull/302) Euroflex: keine Ablage mehr im Paperless des Vereins, Ausdrucke sicher im Ablageordner
- 16.11.2026 [#306](https://github.com/lautor80/Homeprojekt/pull/306) Euroflex: mehrere Fahrten in einem Auftrag, Zusammenführen, ohne Rechnung abschließen
- 16.11.2026 [#309](https://github.com/lautor80/Homeprojekt/pull/309) Euroflex: E-Mail aus Outlook (.eml) in den Auftrag ziehen – Anhänge werden abgelegt
- 17.11.2026 [#310](https://github.com/lautor80/Homeprojekt/pull/310) Euroflex: Mail-Workflows Eingang (Outlook 365 → Auftrag) und Versenden über Outlook
- 17.11.2026 [#311](https://github.com/lautor80/Homeprojekt/pull/311) Euroflex Auftragsliste: Lade-/Entladezeiten und Abrechnungsstatus
- 17.11.2026 [#312](https://github.com/lautor80/Homeprojekt/pull/312) Euroflex-Tabellen anpassen: Spalten, Filter, Sortierung in Varianten
- 17.11.2026 [#314](https://github.com/lautor80/Homeprojekt/pull/314) Euroflex: Versand- und Druckdialoge schließen sofort
- 17.11.2026 [#318](https://github.com/lautor80/Homeprojekt/pull/318) Euroflex Stops: Vorschläge aus früheren Aufträgen
- 17.11.2026 [#319](https://github.com/lautor80/Homeprojekt/pull/319) Euroflex: Rechnungsversand aus Buchhaltungspostfach mit BCC (DATEV)
- 17.11.2026 [#321](https://github.com/lautor80/Homeprojekt/pull/321) Euroflex Mail-Workflows: Absender je Dokumentart, BCC Rechnung, mehrere Eingangspostfächer
- 17.11.2026 [#326](https://github.com/lautor80/Homeprojekt/pull/326) Posteingang: Nummernsuche zuerst mit Fundstellen, OCR gescannter PDFs, Anhänge links
- 17.11.2026 [#327](https://github.com/lautor80/Homeprojekt/pull/327) Posteingang: Herkunft der Nummer mit Textausschnitt, Datum nicht als Auftragsnummer
- 18.11.2026 [#329](https://github.com/lautor80/Homeprojekt/pull/329) Posteingang: Absenderbaum nach Domain und Adresse
- 18.11.2026 [#330](https://github.com/lautor80/Homeprojekt/pull/330) Posteingang: eigene Postfächer im Absenderbaum trennen
- 18.11.2026 [#339](https://github.com/lautor80/Homeprojekt/pull/339) Posteingang: Dateien am Auftrag öffnen, Ordner per Knopf anzeigen
- 18.11.2026 [#340](https://github.com/lautor80/Homeprojekt/pull/340) Aufträge: Neu ablegen; Posteingang: direkt in den Auftragsordner übertragen
- 18.11.2026 [#341](https://github.com/lautor80/Homeprojekt/pull/341) Posteingang: „Erneut ablegen“ je E-Mail, Inhalte nach Übernahme aufbewahren
- 18.11.2026 [#343](https://github.com/lautor80/Homeprojekt/pull/343) Posteingang: zugeordnete E-Mails dauerhaft herunterladbar
- 18.11.2026 [#344](https://github.com/lautor80/Homeprojekt/pull/344) Posteingang: Ablage nur mit Bestätigung, Auftrag ändern, Dateien bleiben lesbar
- 19.11.2026 [#352](https://github.com/lautor80/Homeprojekt/pull/352) Euroflex: Kontakte als Korrespondenten nach Paperless
- 19.11.2026 [#353](https://github.com/lautor80/Homeprojekt/pull/353) Euroflex: Belege beim Drucken und Versenden automatisch in Paperless
- 19.11.2026 [#354](https://github.com/lautor80/Homeprojekt/pull/354) Euroflex: Paperless-Feld „Auftrag“, Dokument-Popup und Migration lokaler Auftragsordner
- 19.11.2026 [#355](https://github.com/lautor80/Homeprojekt/pull/355) Euroflex: Neudruck als neue Version des Paperless-Dokuments

**Fehlerbehebung**

- 17.11.2026 [#315](https://github.com/lautor80/Homeprojekt/pull/315) Euroflex Auftrag: Kontakt bearbeiten für Kunde, Unternehmer, Rechnungsempfänger
- 17.11.2026 [#316](https://github.com/lautor80/Homeprojekt/pull/316) Euroflex-Rechnung: „Rechnungsnummer“ statt „Rechnungs-Nr.“ (DATEV), Nummer groß neben dem Titel
- 17.11.2026 [#317](https://github.com/lautor80/Homeprojekt/pull/317) Euroflex Auftrag: neuen Kontakt direkt übernehmen
- 17.11.2026 [#323](https://github.com/lautor80/Homeprojekt/pull/323) API-Schlüssel im falschen Header klar melden (Euroflex-Maileingang: write EPIPE)
- 17.11.2026 [#324](https://github.com/lautor80/Homeprojekt/pull/324) Euroflex Mailversand: Absender ausdrücklich setzen (Alias-Postfächer)
- 17.11.2026 [#325](https://github.com/lautor80/Homeprojekt/pull/325) Euroflex Mailversand: Doku zum Absender korrigiert (eigenes Postfach statt Alias)
- 17.11.2026 [#328](https://github.com/lautor80/Homeprojekt/pull/328) Posteingang: OCR-Nummernsuche nur noch JJJJ_NNNN mit Unterstrich

### Vermietung

**Neu und geändert**

- 19.11.2026 [#345](https://github.com/lautor80/Homeprojekt/pull/345) Neues Modul Vermietung: Mieteinnahmen, laufende Kosten, Zähler, Nebenkostenabrechnung, Paperless
- 19.11.2026 [#346](https://github.com/lautor80/Homeprojekt/pull/346) Vermietung: Mieteingang in den Folgemonat kopieren
- 19.11.2026 [#347](https://github.com/lautor80/Homeprojekt/pull/347) Vermietung: Gemeinschaftszähler, Teilung nach Fläche/Personen
- 19.11.2026 [#348](https://github.com/lautor80/Homeprojekt/pull/348) Vermietung: Haushaltsstrom (gemeinsam) nach Personen
- 19.11.2026 [#349](https://github.com/lautor80/Homeprojekt/pull/349) Vermietung: Kostenart Telefon/Internet
- 19.11.2026 [#350](https://github.com/lautor80/Homeprojekt/pull/350) Vermietung: Kostenbetrag aus Jahreswert
- 19.11.2026 [#351](https://github.com/lautor80/Homeprojekt/pull/351) Vermietung: Ausdruck Kostenaufteilung (Querformat)

### WCA Zeitenkontrolle

**Neu und geändert**

- 20.11.2026 [#359](https://github.com/lautor80/Homeprojekt/pull/359) WCA Zeitenkontrolle: neues Modul (Tempo-Import und Prüfung der Zeitbuchungen)
- 22.11.2026 [#363](https://github.com/lautor80/Homeprojekt/pull/363) WCA: Funde per „Freigeben“ akzeptieren
- 22.11.2026 [#365](https://github.com/lautor80/Homeprojekt/pull/365) WCA: Drilldown je Person (Kategorie → Projekt → Tätigkeit)
- 22.11.2026 [#366](https://github.com/lautor80/Homeprojekt/pull/366) WCA: mehrere Zeiträume und frei gruppierbarer Buchungsbaum

### Portalbasis

**Neu und geändert**

- 16.11.2026 [#305](https://github.com/lautor80/Homeprojekt/pull/305) Nextcloud-Export wiederholen und Ursache nennen; Tabellenansicht als Baum nach Schema
- 20.11.2026 [#358](https://github.com/lautor80/Homeprojekt/pull/358) Neue Admin-App „Jobs“: ein-/ausplanen, Jetzt ausführen, Protokoll je Lauf – alle Hintergrundläufe als Jobs

**Fehlerbehebung**

- 16.11.2026 [#291](https://github.com/lautor80/Homeprojekt/pull/291) Jugendtraining: Knopf „Importieren“ bleibt bei schmalem Fenster sichtbar
- 17.11.2026 [#320](https://github.com/lautor80/Homeprojekt/pull/320) Tabellen anpassen: Sortierung bleibt beim Speichern einer Variante erhalten
- 18.11.2026 [#342](https://github.com/lautor80/Homeprojekt/pull/342) Nextcloud-Export: Vollständigkeit prüfen, abgebrochene Läufe erkennen und wiederholen

## Version 0.2

09.11.2026 – 15.11.2026 · KW 46 · 306 Änderungen

Schwerpunkte: TC Oberthal 216 · Euroflex 22 · Portalbasis 68

**Neue Apps:** Meine Daten (`/tco/meine-daten`) · Statistik (`/admin/statistik`) · Vereinskalender (`/tco/kalender`) · Mein Verzehr (`/tco/verzehr`) · Theke (`/tco/theke`) · Verzehrbuch (`/tco/verzehrbuch`) · Mitgliedsanträge (`/tco/mitgliedsantraege`, [#12](https://github.com/lautor80/Homeprojekt/pull/12)) · Registrierungen (`/tco/registrierungen`, [#12](https://github.com/lautor80/Homeprojekt/pull/12)) · Produkte (`/tco/produkte`, [#26](https://github.com/lautor80/Homeprojekt/pull/26)) · Tabellenansicht (`/admin/tabellen`, [#34](https://github.com/lautor80/Homeprojekt/pull/34)) · Anbindungen (`/admin/anbindungen`, [#40](https://github.com/lautor80/Homeprojekt/pull/40)) · Mitgliedergruppen (`/tco/gruppen`, [#50](https://github.com/lautor80/Homeprojekt/pull/50)) · E-Mail-Protokoll (`/admin/mailprotokoll`, [#73](https://github.com/lautor80/Homeprojekt/pull/73)) · Dokumenteneingang (`/tco/dokumenteneingang`, [#85](https://github.com/lautor80/Homeprojekt/pull/85)) · Schnuppertraining (`/tco/schnuppertraining`, [#89](https://github.com/lautor80/Homeprojekt/pull/89)) · Rollenmatrix (`/admin/rollenmatrix`, [#113](https://github.com/lautor80/Homeprojekt/pull/113)) · Präsentationen (`/tco/praesentationen`, [#150](https://github.com/lautor80/Homeprojekt/pull/150)) · Spielerdaten (nuLiga) (`/tco/spielerdaten`, [#163](https://github.com/lautor80/Homeprojekt/pull/163)) · Schaden melden (`/tco/schaden`, [#209](https://github.com/lautor80/Homeprojekt/pull/209)) · Instandhaltung (`/tco/instandhaltung`, [#209](https://github.com/lautor80/Homeprojekt/pull/209)) · Hallenschlüssel (`/tco/hallenschluessel`, [#216](https://github.com/lautor80/Homeprojekt/pull/216)) · Funktionen (`/admin/funktionen`, [#240](https://github.com/lautor80/Homeprojekt/pull/240)) · Schnittstellen (`/admin/schnittstellen`, [#250](https://github.com/lautor80/Homeprojekt/pull/250)) · Zugänge (`/tco/zugaenge`, [#264](https://github.com/lautor80/Homeprojekt/pull/264)) · LSVS-Bestandsmeldung (`/tco/lsvs`, [#282](https://github.com/lautor80/Homeprojekt/pull/282))

### TC Oberthal

**Neu und geändert**

- 09.11.2026 Automatische Zuordnung: erste Stufe Tag, zweite Stufe Person
- 09.11.2026 Hallenrechnung: Gutschrift mit freiem Einzelpreis und Konto (Erlöskonto je Position, fließt in die Zahlungsaufteilung)
- 09.11.2026 Ablagefeld der Navigation als Illustrated Message (DragFilesToUpload, Dot)
- 09.11.2026 Dokumenten-Upload: Button „Dateien wählen“ entfällt (Ablagefeld genügt)
- 09.11.2026 Ablagefeld als Illustrated Message (DragFilesToUpload) für alle Datei-Uploads: Mitglieder-Dokumente, Aufnahmeantrag, Dokumenten-Upload, Bankimport, SAP-/CSV-Importe, Jugendtraining, Logos, Hallenabrechnung und Sicherung (Ablage-Dialog)
- 09.11.2026 #33 Mitglieder-Dokumente: Gesamtzahl, Standardfilter laufendes Jahr, Filter nach Dokumentart und Freitext
- 09.11.2026 Mailprotokoll: Filter nach Anwendung und Zeitraum (Tag/Uhrzeit), gefiltert oder ganz leeren
- 09.11.2026 #10 n8n-Platzhalter „__n8n_BLANK_VALUE_…“ als Webhook-Schlüssel erkennen und ablehnen
- 09.11.2026 #29 Teilzahlungen als eigener Abschnitt, Aktionen als Symbole mit Tooltip, Art als Label; #31 SAP-Kennzeichen für Rechnungs-PDF bei Zuordnung im Bankimport, Nachpflege offener Belege
- 09.11.2026 #10 Mailversand: Klartext statt „Interner Fehler“, Verbindungstest prüft den Webhook-Schlüssel ohne Mailversand, Schlüssel getrimmt
- 09.11.2026 #10 Erneut senden: Registrierung nach unzustellbarem Link zurück in die E-Mail-Bestätigung
- 09.11.2026 #10 Mailprotokoll: fehlgeschlagene E-Mails je Zeile erneut senden (Zugangslinks neu erzeugt, Kennwort-Links nicht gespeichert)
- 09.11.2026 #28 Vereinsübersicht: Finanzen vor Clubhaus, aktive Jugendliche, Belegungsquote der Halle (Buchungszeiten), nicht abgerechnete Hallenbuchungen; #30 Benutzerverwaltung: Livesuche und Filter Mitglieder/Hallennutzer
- 09.11.2026 #26 Massenpflege Erlöskonto je Produktbereich; #27 Meine Daten auch für Hallennutzer mit Mitgliedszuordnung (Mitgliedsstamm)
- 09.11.2026 #12: Bereich „Beiträge und Fälligkeit“ (Mitgliedschaft/Jugendtraining getrennt, Summen je Turnus, Beginn 1.1./1.7. bzw. Monatsbeginn); Übernahme mit gleichem Vertragsbeginn
- 09.11.2026 #12: Mitgliedsbeitrag Inaktiv im Online-Antrag nicht mehr anbieten
- 09.11.2026 #12: weitere Personen nur mit Familienbeitrag (ohne eigene Mitgliedschaft), je weitere Person bis 21 Jahre bis zu 2x Jugendtraining
- 09.11.2026 #12: Jugendkennzeichen nur für Mitgliedschaften
- 09.11.2026 #12: je Person eine Mitgliedschaft und bis zu 2 Trainingseinheiten, Altersregeln (Jugendbeitrag unter 18, Training bis 21), Kündigungsfristen mit Bestätigung
- 09.11.2026 Mailprotokoll: Reihenfolge nach id
- 09.11.2026 #10: „Zum Vereinsportal registrieren“, Mailprotokoll und Testmail (Diagnose n8n-Versand)
- 09.11.2026 Einladung: Hilfsfunktion
- 09.11.2026 #10: Einladung zum Vereinsportal per QR-Code (Sammellauf Mail/Brief) und Schnellweg E-Mail + Geburtsdatum bei der Registrierung
- 09.11.2026 #10: Anmeldeseite „Zum Vereinsportal anmelden“, Registrierung mit Anrede und Anschrift (Pflicht, geprüft), Meine Daten für externe Hallennutzer
- 09.11.2026 Mailversand: Absender ist, wer auf Senden drückt (Anfragekontext), Ersatz je Anwendung als Rückfall
- 09.11.2026 n8n-Mailversand: zweites SMTP-Konto (Benjamin Hartyniuk) mit Weiche nach Absender
- 09.11.2026 Mailversand generisch: Absender je Anwendung, BCC, Antwortadresse; n8n-Workflow mit Erlaubnisliste
- 09.11.2026 Mitgliedsantrag: Begrenzung 10 je Stunde und IP
- 09.11.2026 Typfehler Mitgliedsanträge
- 09.11.2026 Typfehler #10/#12
- 09.11.2026 Tests #25/#26 korrigiert (FI-Belege unveränderlich, Benutzername)
- 09.11.2026 Hallenabrechnung: Hinweise je Laden aus aktuellen Daten (ß-Abgleich, Adressnummer der Rechnung)
- 09.11.2026 Sammelrechnung: bestehende Rechnungen der Person als Ziel anbieten, Splitbuchung
- 09.11.2026 Meine Trainingszeiten: Button „Zeit erfassen“ entfällt (Erfassung über den Kalender), Löschknopf je Zeile
- 09.11.2026 Sammelrechnung: Screenshot als Paperless-Beleg behalten, per DOKID erneut lesen, mit den Positionen verknüpfen
- 09.11.2026 Sammelrechnung: Mannschaftsaufstellungen (nuLiga) erkennen – Überschrift, Rang, Position und LK werden übergangen
- 09.11.2026 Vereinskalender: Veranstaltungen mit An-/Abmeldung, Gruppen/Mannschaften, eigene Berechtigungsobjekte
- 09.11.2026 Hallenabrechnung: Rechnungen ohne Hallenbuchung (Sammelrechnung), Namensabgleich aus Text oder Bild
- 09.11.2026 Vereinsübersicht: Mitglieder-Kennzahlen zeilenweise im Layout des Arbeitsvorrats, beide zu Beginn der Seite
- 09.11.2026 Meine Trainingszeiten: inputMode
- 09.11.2026 Meine Trainingszeiten: Monatsübersicht mit Ferien/Feiertagen, Dauer-Stepper, vorzeitig einreichen, Öffnung anfragen
- 09.11.2026 Hallenabrechnung: Probleme (Zuordnung, Anschrift, Versandweg, Preis) direkt in der Personenliste
- 09.11.2026 Verzehr: Belegnummern-Folge korrekt ermitteln (substr mit int-Parameter)
- 09.11.2026 Test: Diagnose Neuabrechnung
- 09.11.2026 Verzehr: nach Storno einer Sammelabrechnung einzelne Verbräuche stornieren und neu abrechnen
- 09.11.2026 Verzehr: Vorschau-PDF der Sammelabrechnungen im Vereinslayout
- 09.11.2026 Verzehr: Gastdaten beim Erweitern behalten, Testkonten
- 09.11.2026 Verzehr: Getränkebereich 100–199, Test-Stichtage
- 09.11.2026 Verzehr: Typen der Beleglisten
- 09.11.2026 Clubhaus-Verzehr: Mein Verzehr, Theke, Verzehrbuch mit Sammelabrechnung
- 09.11.2026 [#12](https://github.com/lautor80/Homeprojekt/pull/12) Zugang (#10) und Mitgliedsantrag online
- 09.11.2026 [#18](https://github.com/lautor80/Homeprojekt/pull/18) Hallenrechnung: Zahlung nach Erlöskonten der Produkte aufteilen
- 09.11.2026 [#26](https://github.com/lautor80/Homeprojekt/pull/26) Vereinsübersicht (#25) und Produkte pflegen
- 09.11.2026 [#35](https://github.com/lautor80/Homeprojekt/pull/35) Mitgliedsbeiträge: Spalte Turnus verbreitert
- 09.11.2026 [#37](https://github.com/lautor80/Homeprojekt/pull/37) Forecast: Kategorie-Spalte breiter, Gruppenzeilen umbrechen nicht mehr
- 09.11.2026 [#40](https://github.com/lautor80/Homeprojekt/pull/40) Anbindungen zentral (Schritt 1+2): core.verbindungen, Administration …
- 09.11.2026 [#41](https://github.com/lautor80/Homeprojekt/pull/41) Anbindungen zentral (Schritt 3): E-Mail-Versand, Mailprotokoll und Ersatzabsender im Kern
- 09.11.2026 [#42](https://github.com/lautor80/Homeprojekt/pull/42) Anbindungen zentral (Schritt 4): TCO-Importe (EP3, Rückmeldungen, Ferien) als modulgemeldete Verbindungen
- 09.11.2026 [#44](https://github.com/lautor80/Homeprojekt/pull/44) Anbindungen zentral (Schritt 5): Altspalten und alte Mailprotokoll-Tabelle entfernen
- 09.11.2026 [#50](https://github.com/lautor80/Homeprojekt/pull/50) #33 Mitgliedergruppen: Mitglieder nach Kategorien gruppieren (Baum)
- 09.11.2026 [#51](https://github.com/lautor80/Homeprojekt/pull/51) Mitgliedergruppen: Filter nach Geschlecht, Alter und Jahrgang beim Aufnehmen
- 09.11.2026 [#53](https://github.com/lautor80/Homeprojekt/pull/53) #33 Mitgliedergruppen: Hierarchieregel – je Linie nur eine Zuordnung
- 09.11.2026 [#54](https://github.com/lautor80/Homeprojekt/pull/54) #33 Vereinskalender: Liste filterbar und Kopierfunktion
- 09.11.2026 [#55](https://github.com/lautor80/Homeprojekt/pull/55) #33 Gruppen in „Meine Mitgliedschaft“, Kalenderfilter „Nur meine Gruppen“, Ziehen und Ablegen
- 09.11.2026 [#56](https://github.com/lautor80/Homeprojekt/pull/56) #29 Hallenabrechnung: Text manueller Positionen änderbar
- 09.11.2026 [#57](https://github.com/lautor80/Homeprojekt/pull/57) #29 Hallenabrechnung: Sammelversand per E-Mail
- 09.11.2026 [#59](https://github.com/lautor80/Homeprojekt/pull/59) #29 Hallenabrechnung: Kontierung als Spalte, Positionen änderbar, Text der Sammel-E-Mail
- 09.11.2026 [#60](https://github.com/lautor80/Homeprojekt/pull/60) #11 Platz buchen: Preisklassen farbig neben der Uhrzeit, Training grau
- 10.11.2026 [#63](https://github.com/lautor80/Homeprojekt/pull/63) #16 Vereinskalender: Veranstaltungen in Masse aus eingefügtem Spielplan anlegen
- 10.11.2026 [#64](https://github.com/lautor80/Homeprojekt/pull/64) #11 Hallenpreise: Pflege als Wochenplan (sieben Wochentage nebeneinander)
- 10.11.2026 [#65](https://github.com/lautor80/Homeprojekt/pull/65) #16 Vereinskalender: Anleitung zur Massenanlage im Dialog
- 10.11.2026 [#66](https://github.com/lautor80/Homeprojekt/pull/66) #16 Gruppen: Regelwerk nach Alter, Rückmeldungen nur für Mitglieder der Gruppe
- 10.11.2026 [#67](https://github.com/lautor80/Homeprojekt/pull/67) #11 Platz buchen: Farbschema der Hallenpreise und Absprung zur Preisliste
- 10.11.2026 [#68](https://github.com/lautor80/Homeprojekt/pull/68) #16 Regelwerk der Mitgliedergruppen: Geschlecht als Kriterium je Regel
- 10.11.2026 [#69](https://github.com/lautor80/Homeprojekt/pull/69) #16 Mitgliedergruppen: Position, Regelwerk je Gruppe, Neu berechnen
- 10.11.2026 [#70](https://github.com/lautor80/Homeprojekt/pull/70) #16 Vereinskalender: Veranstaltungen in der Monatsansicht hervorheben
- 10.11.2026 [#71](https://github.com/lautor80/Homeprojekt/pull/71) #16 Vereinskalender: Farbmuster je Art in der Monatsansicht
- 10.11.2026 [#75](https://github.com/lautor80/Homeprojekt/pull/75) #16 Vereinskalender: Tabelle mit Massenbearbeitung und Regelwerk; Gruppenbaum klarer
- 10.11.2026 [#79](https://github.com/lautor80/Homeprojekt/pull/79) Vereinskalender Tabelle: Auswahl löschen, nur noch ein Scrollbereich
- 10.11.2026 [#85](https://github.com/lautor80/Homeprojekt/pull/85) Dokumenteneingang: E-Mails und Anhänge nach Regelwerk ablegen
- 10.11.2026 [#89](https://github.com/lautor80/Homeprojekt/pull/89) Schnuppertraining: Anmeldung, Kategorie im Mitgliederstamm, Beitritt (#86)
- 10.11.2026 [#90](https://github.com/lautor80/Homeprojekt/pull/90) Maileingang und Dokumenteneingang zusammenführen
- 10.11.2026 [#91](https://github.com/lautor80/Homeprojekt/pull/91) Schnuppertraining in den Bereich Jugend (#86)
- 10.11.2026 [#92](https://github.com/lautor80/Homeprojekt/pull/92) Dokumenteneingang: Posteingang aus dem Portal abrufen, regellose Mails neu bewerten (#88)
- 10.11.2026 [#93](https://github.com/lautor80/Homeprojekt/pull/93) Dokumenteneingang: Custom Fields, Anhänge zusammenfassen, Qualifizierung in n8n (#88)
- 10.11.2026 [#94](https://github.com/lautor80/Homeprojekt/pull/94) Prüfliste: Regel bearbeiten bzw. bestehende Regel zuordnen (#88)
- 10.11.2026 [#95](https://github.com/lautor80/Homeprojekt/pull/95) Dokumenteneingang: Zielordner aus dem Postfach wählen, ausstehende E-Mail-Behandlung ändern (#88)
- 10.11.2026 [#96](https://github.com/lautor80/Homeprojekt/pull/96) #16 Vereinskalender: Gruppen / Mannschaften im Layout der Mitgliedergruppen
- 10.11.2026 [#97](https://github.com/lautor80/Homeprojekt/pull/97) #33 Verträge als Baum mit allen verknüpften Personen
- 10.11.2026 [#98](https://github.com/lautor80/Homeprojekt/pull/98) #21 Meine Trainingszeiten: Schnuppertraining mit Übersicht und Teilnehmern
- 10.11.2026 [#100](https://github.com/lautor80/Homeprojekt/pull/100) #29 Hallenabrechnung: Importprotokoll nennt neue Kunden und neue Buchungen
- 10.11.2026 [#101](https://github.com/lautor80/Homeprojekt/pull/101) #29 Hallenabrechnung: neue Buchungen nach Import rot markieren
- 10.11.2026 [#102](https://github.com/lautor80/Homeprojekt/pull/102) #16 Vereinskalender: einfache Ansicht für Mitglieder, weitere Personen bei der Anmeldung
- 10.11.2026 [#104](https://github.com/lautor80/Homeprojekt/pull/104) #103 Belegungsquote: Zeitraum wählbar, Buchungen ohne Platz und Kapazität korrigiert
- 10.11.2026 [#106](https://github.com/lautor80/Homeprojekt/pull/106) #105 Benutzer: Zugangslinks an Personen aus eingefügter Liste
- 10.11.2026 [#107](https://github.com/lautor80/Homeprojekt/pull/107) #103 EP3-Import: Zeitraum wählbar, gelieferter Zeitraum im Protokoll
- 10.11.2026 [#114](https://github.com/lautor80/Homeprojekt/pull/114) #105 Einladen: Mailtext anpassbar, Filter „nur mit E-Mail“, keine Vorauswahl, Kopie an den Versender
- 10.11.2026 [#115](https://github.com/lautor80/Homeprojekt/pull/115) #103 Vereinsübersicht: offene Hallenstunden mit künftigen Buchungen und nicht bezahlten Rechnungen
- 11.11.2026 [#116](https://github.com/lautor80/Homeprojekt/pull/116) #10 Registrierung in Schritten
- 11.11.2026 [#129](https://github.com/lautor80/Homeprojekt/pull/129) Platz buchen für Admin/Hallenwart, Schnuppertraining, Belegung bis 7 Tage (#11)
- 11.11.2026 [#130](https://github.com/lautor80/Homeprojekt/pull/130) Mitgliedsantrag: Vertragsangebot per persönlichem Link (#12)
- 11.11.2026 [#131](https://github.com/lautor80/Homeprojekt/pull/131) Platzverwaltung → Belegung: freie Zeit direkt eintragen (#11)
- 11.11.2026 [#132](https://github.com/lautor80/Homeprojekt/pull/132) Vertragsangebot: alles übernehmen, nur bestätigen, Mitgliederinfo nach Freigabe (#12)
- 11.11.2026 [#133](https://github.com/lautor80/Homeprojekt/pull/133) Vertragsangebot (#12): aktive Mitglieder und abweichender Zahler
- 11.11.2026 [#134](https://github.com/lautor80/Homeprojekt/pull/134) Platzverwaltung (#11): Termin in der Belegung ändern und kopieren
- 11.11.2026 [#135](https://github.com/lautor80/Homeprojekt/pull/135) Vertragsangebot (#12): Erweiterung ohne Mitgliedschaft, Bank maskiert, E-Mail anpassbar
- 11.11.2026 [#140](https://github.com/lautor80/Homeprojekt/pull/140) Dokumenteneingang: mehrere Werte je Bedingung (ODER)
- 11.11.2026 [#142](https://github.com/lautor80/Homeprojekt/pull/142) Mitglieder (#33): Vertragsbeginn in der Mitglieder-App immer änderbar
- 11.11.2026 [#143](https://github.com/lautor80/Homeprojekt/pull/143) Vereinsübersicht (#30): registrierte Benutzer über die Zeit
- 11.11.2026 [#144](https://github.com/lautor80/Homeprojekt/pull/144) Hallenabrechnung (#20): EP3-Abgleich, Import-Knöpfe nur bei Abweichung
- 11.11.2026 [#145](https://github.com/lautor80/Homeprojekt/pull/145) Vereinsübersicht/Finanzen (#28): nicht bezahlte Rechnungen in Saldo Konten und Liquidität
- 11.11.2026 [#147](https://github.com/lautor80/Homeprojekt/pull/147) Platzverwaltung (#11): mobile Leiste, Buchungsdetail mit Benutzer und Zeitpunkt
- 11.11.2026 [#148](https://github.com/lautor80/Homeprojekt/pull/148) Präsentationsvorlage (#146): PowerPoint im TCO-Branding, Vorschläge zum Export
- 11.11.2026 [#150](https://github.com/lautor80/Homeprojekt/pull/150) Präsentationen: PowerPoint aus Sammelkorb und eigenen Vorlagen (#146)
- 11.11.2026 [#151](https://github.com/lautor80/Homeprojekt/pull/151) Platz buchen: Abo-Termine mit Einzelabrechnung selbst stornieren (#83)
- 11.11.2026 [#152](https://github.com/lautor80/Homeprojekt/pull/152) FI-Belege: Perioden abschließen (#3)
- 12.11.2026 [#155](https://github.com/lautor80/Homeprojekt/pull/155) Mitglieder: geführte Vorgänge Beitragswechsel, Jugendtraining, Kündigung (#154)
- 12.11.2026 [#157](https://github.com/lautor80/Homeprojekt/pull/157) Meine Mitgliedschaft: geführte Vorgänge Beitragswechsel, Jugendtraining, Kündigung (#154)
- 12.11.2026 [#163](https://github.com/lautor80/Homeprojekt/pull/163) Sport: Spielerdaten aus nuLiga – ID-Nr. und LK abgleichen (#162)
- 12.11.2026 [#165](https://github.com/lautor80/Homeprojekt/pull/165) Spielerdaten: Übersicht aller Mitglieder mit Reitern Mit/Ohne ID-Nr. und Suche (#162)
- 12.11.2026 [#166](https://github.com/lautor80/Homeprojekt/pull/166) Spielerdaten: Eintritt, Leiste Alle/Mit/Ohne ID-Nr., „Für Meldung irrelevant“ (#162)
- 12.11.2026 [#169](https://github.com/lautor80/Homeprojekt/pull/169) Mitglieder: IBAN prüfen mit BIC/Kreditinstitut, neues SEPA-Mandat
- 12.11.2026 [#177](https://github.com/lautor80/Homeprojekt/pull/177) Platz buchen (#11): Halle verschlossen ohne Schlüssel, Arbeitsvorrat Hallenwart, freie Felder umrandet
- 12.11.2026 [#180](https://github.com/lautor80/Homeprojekt/pull/180) Vereinsübersicht: Arbeitsvorrat als Baum nach Rolle mit Anzahl
- 12.11.2026 [#182](https://github.com/lautor80/Homeprojekt/pull/182) Arbeitsvorrat: Zuordnung nach Rolle, Unterpunkte über die ganze Breite
- 12.11.2026 [#183](https://github.com/lautor80/Homeprojekt/pull/183) Meine Mitgliedschaft: Kündigen mit Mehrfachauswahl gültiger Verträge
- 12.11.2026 [#184](https://github.com/lautor80/Homeprojekt/pull/184) Arbeitsvorrat Hallenwart: „mit dem Kunden geklärt“, Übersicht aktualisiert sich selbst
- 12.11.2026 [#185](https://github.com/lautor80/Homeprojekt/pull/185) Kündigen-Dialog: Auswahl im Vertragsbaum mit Kästchen und Vertragsende
- 12.11.2026 [#186](https://github.com/lautor80/Homeprojekt/pull/186) Platz buchen: Meine Rechnungen mit PDF aus Paperless
- 12.11.2026 [#187](https://github.com/lautor80/Homeprojekt/pull/187) Mitglieder-Benutzer haben immer das Recht für Hallenbuchungen
- 12.11.2026 [#189](https://github.com/lautor80/Homeprojekt/pull/189) Spielerdaten: Prüffälle bei ähnlichen Namen, Zuordnung von Hand, Buchstaben-Baum
- 12.11.2026 [#190](https://github.com/lautor80/Homeprojekt/pull/190) Jugendtraining: keine Obergrenze bei der Selbstbuchung
- 12.11.2026 [#191](https://github.com/lautor80/Homeprojekt/pull/191) Platz buchen: aktuelle Rechnung ist die nicht versendete/offene
- 12.11.2026 [#192](https://github.com/lautor80/Homeprojekt/pull/192) Abo-Bewerbung für die Halle (#11)
- 12.11.2026 [#193](https://github.com/lautor80/Homeprojekt/pull/193) Abo-Bewerbung (#11): Nacharbeiten
- 12.11.2026 [#194](https://github.com/lautor80/Homeprojekt/pull/194) Abo-Bewerbung (#11): Bewerbungen im Arbeitsvorrat, E-Mail-Ausnahmen erledigen
- 12.11.2026 [#195](https://github.com/lautor80/Homeprojekt/pull/195) Vereinskalender: Löschen nur ohne Anmeldungen, mit Bestätigung
- 12.11.2026 [#196](https://github.com/lautor80/Homeprojekt/pull/196) Abo-Bewerbung (#11): Preise, Karten, Datepicker, Training
- 12.11.2026 [#197](https://github.com/lautor80/Homeprojekt/pull/197) Abo-Bewerbung (#11): Gesamtwert in den Zellen
- 12.11.2026 [#198](https://github.com/lautor80/Homeprojekt/pull/198) FI Bankimport: Hallenrechnung auch am Betrag erkennen
- 12.11.2026 [#199](https://github.com/lautor80/Homeprojekt/pull/199) Vereinsübersicht: Überweisung an Einreicher (Dokumenten-Upload) beim Kassenwart
- 12.11.2026 [#200](https://github.com/lautor80/Homeprojekt/pull/200) Abo-Bewerbung (#11): Reservierung und Abo-Beginn nach Einzelbuchungen
- 12.11.2026 [#201](https://github.com/lautor80/Homeprojekt/pull/201) Vereinskalender: Familiensicht; Dokumenten-Upload ohne Tags
- 12.11.2026 [#202](https://github.com/lautor80/Homeprojekt/pull/202) Abo-Bewerbung (#11): Wert nur in freien Stunden
- 12.11.2026 [#203](https://github.com/lautor80/Homeprojekt/pull/203) Seitenmenü: neue Aufgaben an der Vereinsübersicht anzeigen
- 12.11.2026 [#204](https://github.com/lautor80/Homeprojekt/pull/204) Abo-Bewerbung (#11): Verwaltungstabelle – Umschalter, Sortieren, Filtern, Wartelisten-Dialog
- 12.11.2026 [#206](https://github.com/lautor80/Homeprojekt/pull/206) Abo-Bewerbung (#11): Spaltenfilter als Auswahllisten
- 12.11.2026 [#209](https://github.com/lautor80/Homeprojekt/pull/209) Instandhaltung / Schadensmeldung mit Anzeige in der Vereinsübersicht (#205)
- 13.11.2026 [#211](https://github.com/lautor80/Homeprojekt/pull/211) Instandhaltung: Stammdaten (Wo, Matrix, Zuständigkeit), Protokoll, Formular in Paperless (#205)
- 13.11.2026 [#214](https://github.com/lautor80/Homeprojekt/pull/214) Instandhaltung: Priorität, Termine, Istkosten, Paperless-Dokumente mit FI-Verknüpfung, Listenvarianten (#205)
- 13.11.2026 [#216](https://github.com/lautor80/Homeprojekt/pull/216) Hallenschlüssel: Ausgabe/Rückgabe mit Quittung, Paperless-Beleg, Rechnung/Gutschrift, Altdaten (#215)
- 13.11.2026 [#217](https://github.com/lautor80/Homeprojekt/pull/217) Hallenschlüssel: Abgleich mit früheren Kontobewegungen (FI-Belege)
- 13.11.2026 [#218](https://github.com/lautor80/Homeprojekt/pull/218) Hallenschlüssel: Altdaten mit Vorschau, Zuweisung und optionaler Buchung
- 13.11.2026 [#220](https://github.com/lautor80/Homeprojekt/pull/220) Hallenschlüssel: Auswahlliste aller Personen für die Zuweisung
- 13.11.2026 [#221](https://github.com/lautor80/Homeprojekt/pull/221) Vereinsübersicht: Diagramm Einzelbuchungen der Halle
- 13.11.2026 [#222](https://github.com/lautor80/Homeprojekt/pull/222) Ansichtsvarianten für alle Apps mit Tabellen
- 13.11.2026 [#223](https://github.com/lautor80/Homeprojekt/pull/223) Dokumenteneingang: Mailtext, PDF-Vorschau und Ablage der E-Mail als PDF
- 13.11.2026 [#224](https://github.com/lautor80/Homeprojekt/pull/224) Arbeitsvorrat: Zahlungsdaten und QR-Code zur Überweisung an Einreicher
- 13.11.2026 [#225](https://github.com/lautor80/Homeprojekt/pull/225) Hallenschlüssel: historische Ausgaben buchen, Wert in der Ausgabemaske
- 13.11.2026 [#226](https://github.com/lautor80/Homeprojekt/pull/226) FI-Belege: Überweisung an Einreicher – Vorschau und QR-Code
- 13.11.2026 [#227](https://github.com/lautor80/Homeprojekt/pull/227) Überweisung an Einreicher: Feld „Eingereicht durch“, Mitglied wählen
- 13.11.2026 [#229](https://github.com/lautor80/Homeprojekt/pull/229) Tabellenansicht ohne Änderungsbeleg; Überweisung an Einreicher: Status Offen/gezahlt
- 13.11.2026 [#230](https://github.com/lautor80/Homeprojekt/pull/230) FI-Belege: Geldkonto gebuchter Belege austauschen
- 14.11.2026 [#242](https://github.com/lautor80/Homeprojekt/pull/242) Funktionsschalter: 14 weitere Funktionen abschaltbar (#232, F1)
- 14.11.2026 [#244](https://github.com/lautor80/Homeprojekt/pull/244) Arbeitsvorrat: Hinweise für Ereignisse der Selbstbedienung (#232, V1 Teil 1)
- 14.11.2026 [#246](https://github.com/lautor80/Homeprojekt/pull/246) Kündigung durch Mitglieder: Freigabe durch den Vorstand (#232)
- 14.11.2026 [#250](https://github.com/lautor80/Homeprojekt/pull/250) Eine App „Schnittstellen“ mit einem Reiter je Schnittstelle (#232, S1 Stufe 1–3)
- 14.11.2026 [#253](https://github.com/lautor80/Homeprojekt/pull/253) E-Mail-Texte des Vereins vorbelegen (#232)
- 14.11.2026 [#254](https://github.com/lautor80/Homeprojekt/pull/254) Einstellungen: Kapitel Hallenschlüssel, Clubhaus, Verzehr (#232, E1 Stufe 3)
- 14.11.2026 [#255](https://github.com/lautor80/Homeprojekt/pull/255) Vereinskalender: Einladungslink aus einer Veranstaltung versenden
- 14.11.2026 [#256](https://github.com/lautor80/Homeprojekt/pull/256) E-Mail-Texte: Mitgliedsantrag, Registrierung und Schnuppertraining vorbelegbar (#232)
- 14.11.2026 [#257](https://github.com/lautor80/Homeprojekt/pull/257) E-Mail-Texte: Vertragsangebot, Hallenrechnung, Verzehr, Startkennwort, Rahmen der Benachrichtigungen (#232)
- 14.11.2026 [#258](https://github.com/lautor80/Homeprojekt/pull/258) Einstellungen: Kapitel Beitragseinzug und Instandhaltung, Paperless-Angaben in den Schnittstellen (#232)
- 14.11.2026 [#260](https://github.com/lautor80/Homeprojekt/pull/260) IBAN und BIC des Vereins nur noch an einer Stelle (#232, E3)
- 14.11.2026 [#261](https://github.com/lautor80/Homeprojekt/pull/261) Produkte und Preise: alle Preise in einer App (#232, N4)
- 14.11.2026 [#262](https://github.com/lautor80/Homeprojekt/pull/262) Importe: gleiche Stelle, gleicher Knopf, gleicher Ablauf (#232, S4)
- 14.11.2026 [#264](https://github.com/lautor80/Homeprojekt/pull/264) Zugänge und Zuordnungen an einer Stelle (#232, N3)
- 14.11.2026 [#265](https://github.com/lautor80/Homeprojekt/pull/265) Mein Bereich: „Meine Daten“ als eine App, „Platz buchen“ mit Reitern (#232, N2, B2)
- 14.11.2026 [#269](https://github.com/lautor80/Homeprojekt/pull/269) Benutzerverwaltung: Rollenabgleich der Vereinsbenutzer, regelmäßig und auf Knopfdruck
- 14.11.2026 [#271](https://github.com/lautor80/Homeprojekt/pull/271) Platzverwaltung: Termine nachträglich stornieren und ändern, auch aus EP3
- 14.11.2026 [#272](https://github.com/lautor80/Homeprojekt/pull/272) Startseite „Hallo <Vorname>“; Vereinskalender zeigt immer die Familientermine
- 14.11.2026 [#273](https://github.com/lautor80/Homeprojekt/pull/273) Platzverwaltung: auch abgerechnete Stunden stornieren – mit Pflichtkommentar
- 14.11.2026 [#277](https://github.com/lautor80/Homeprojekt/pull/277) Mitglieder: Ausdruck „Verträge der Familie“ mit Zahler als PDF
- 15.11.2026 [#281](https://github.com/lautor80/Homeprojekt/pull/281) LSVS-Bestandsmeldung: Austauschdatei für das LSVSnet
- 15.11.2026 [#282](https://github.com/lautor80/Homeprojekt/pull/282) LSVS-Bestandsmeldung als eigene App: Bestätigung, Läufe, Ausdruck, Paperless
- 15.11.2026 [#283](https://github.com/lautor80/Homeprojekt/pull/283) Familie unabhängig vom Zahler: Familienverknüpfung für Vereinskalender und Jugendtraining
- 15.11.2026 [#285](https://github.com/lautor80/Homeprojekt/pull/285) Platz buchen für die Familie: Rechnung an die Person bzw. ihren abweichenden Zahler
- 15.11.2026 [#286](https://github.com/lautor80/Homeprojekt/pull/286) Clubhausabrechnung: Kachel zeigt den aktuellen Saldo
- 15.11.2026 [#288](https://github.com/lautor80/Homeprojekt/pull/288) Haushaltsplan: Konzept und klickbares Mockup
- 15.11.2026 [#289](https://github.com/lautor80/Homeprojekt/pull/289) Mitglieder: E-Mail-Adresse „unzustellbar“ vermerken und Versand unterdrücken

**Fehlerbehebung**

- 09.11.2026 [#52](https://github.com/lautor80/Homeprojekt/pull/52) #16 Vereinskalender: Datum/Zeit-Auswahl wird übernommen
- 09.11.2026 [#58](https://github.com/lautor80/Homeprojekt/pull/58) #29 Hallenabrechnung: Fassung eines Neudrucks lässt sich wieder öffnen
- 10.11.2026 [#61](https://github.com/lautor80/Homeprojekt/pull/61) #29 Hallenabrechnung: Sammelrechnung – Gründe für gesperrtes Sichern sichtbar
- 10.11.2026 [#62](https://github.com/lautor80/Homeprojekt/pull/62) #11 Platz buchen: Preisklassen deutlicher – Zeitspalte farbig hinterlegt
- 10.11.2026 [#72](https://github.com/lautor80/Homeprojekt/pull/72) #11 Hallenabrechnung: Format der Personenliste repariert
- 10.11.2026 [#81](https://github.com/lautor80/Homeprojekt/pull/81) Vereinskalender Tabelle: Suchfeld über alle Textspalten
- 10.11.2026 [#99](https://github.com/lautor80/Homeprojekt/pull/99) #29 Hallenabrechnung: Rechnungssymbol in der Personenliste
- 11.11.2026 [#117](https://github.com/lautor80/Homeprojekt/pull/117) #10 Registrierung: Benutzername nicht vorbelegt
- 11.11.2026 [#136](https://github.com/lautor80/Homeprojekt/pull/136) Platzverwaltung (#11): Termin auf anderen Tag verschieben
- 11.11.2026 [#149](https://github.com/lautor80/Homeprojekt/pull/149) Fix (#28): Einnahmen & Ausgaben startet wieder
- 12.11.2026 [#164](https://github.com/lautor80/Homeprojekt/pull/164) Paperless: Freigabelinks mit öffentlicher Adresse statt LAN-Adresse
- 12.11.2026 [#171](https://github.com/lautor80/Homeprojekt/pull/171) Test Bankverbindung: IBAN mit unbenutzter Bankleitzahl (main wieder grün)
- 12.11.2026 [#174](https://github.com/lautor80/Homeprojekt/pull/174) Vertragsangebot: zweites Jugendtraining wird ergänzt (#12)
- 12.11.2026 [#178](https://github.com/lautor80/Homeprojekt/pull/178) Platz buchen: Schrift in freien Feldern vertikal mittig (#11)
- 12.11.2026 [#181](https://github.com/lautor80/Homeprojekt/pull/181) Platz buchen: Maßstab nach kleinstem Raster – alle freien Felder buchbar (#11)
- 12.11.2026 [#188](https://github.com/lautor80/Homeprojekt/pull/188) Meine Mitgliedschaft: Jugendtraining nur unter 21 Jahren
- 12.11.2026 [#208](https://github.com/lautor80/Homeprojekt/pull/208) Abo-Bewerbung (#11): Warteliste reserviert, Restwert ab tatsächlichem Beginn
- 13.11.2026 [#212](https://github.com/lautor80/Homeprojekt/pull/212) Platz buchen: Zeitachse im Dunkelmodus lesbar (#11)
- 13.11.2026 [#213](https://github.com/lautor80/Homeprojekt/pull/213) Abo-Verwaltung: Wochentag und Uhrzeit getrennt (#11)
- 13.11.2026 [#219](https://github.com/lautor80/Homeprojekt/pull/219) Hallenschlüssel: Altdaten einfügen ohne Paperless-Abfrage, Dokumente nach dem Speichern
- 13.11.2026 [#231](https://github.com/lautor80/Homeprojekt/pull/231) Mitgliederstamm: Schlüsselsektion nur Anzeige
- 14.11.2026 [#267](https://github.com/lautor80/Homeprojekt/pull/267) Austritt beendet die eigenen Verträge zum Austrittsdatum
- 14.11.2026 [#268](https://github.com/lautor80/Homeprojekt/pull/268) Jugendtraining endet immer am 30.09., SEPA-Mandat bis zum letzten Vertrag
- 14.11.2026 [#274](https://github.com/lautor80/Homeprojekt/pull/274) Platzverwaltung: Stornieren im Termin-Dialog funktioniert, Knopf auch im Hochformat
- 14.11.2026 [#279](https://github.com/lautor80/Homeprojekt/pull/279) Zugänge → Zuordnung: Mitgliedsauswahl wird zuverlässig übernommen
- 15.11.2026 [#280](https://github.com/lautor80/Homeprojekt/pull/280) Dokumenteneingang: E-Mail-Regel beim Zuordnen anzeigen und Behandlung nicht blockieren

### Euroflex

**Neu und geändert**

- 11.11.2026 [#122](https://github.com/lautor80/Homeprojekt/pull/122) Euroflex: SAP-Import mit Neuaufbau und ZEU_RGNRKREIS (#121)
- 11.11.2026 [#123](https://github.com/lautor80/Homeprojekt/pull/123) Euroflex: Layout der Masken optimiert (#121)
- 11.11.2026 [#124](https://github.com/lautor80/Homeprojekt/pull/124) Euroflex: Datenimport unter Stammdaten, Wertelisten per Copy & Paste (#121)
- 11.11.2026 [#125](https://github.com/lautor80/Homeprojekt/pull/125) Euroflex: Reiter-Icons, Einzug, schnelle Kontaktauswahl (#121)
- 11.11.2026 [#126](https://github.com/lautor80/Homeprojekt/pull/126) Euroflex: fakturierte Aufträge sperren, Abstände verkleinert (#121)
- 11.11.2026 [#127](https://github.com/lautor80/Homeprojekt/pull/127) Euroflex: Einheiten Gewicht/Lademeter, Rechnungsvorschau wie E-Rechnung (#121)
- 11.11.2026 [#128](https://github.com/lautor80/Homeprojekt/pull/128) Euroflex: Ablageordner auf dem PC für Ausdrucke und Dateien (#121)
- 11.11.2026 [#137](https://github.com/lautor80/Homeprojekt/pull/137) Euroflex (#121): E-Mail mit Anhängen aus dem Auftrag, Ablageordner eingerückt
- 11.11.2026 [#138](https://github.com/lautor80/Homeprojekt/pull/138) Euroflex (#121): E-Mail-Entwurf direkt öffnen
- 11.11.2026 [#139](https://github.com/lautor80/Homeprojekt/pull/139) Euroflex (#121): ohne MwSt Grund wählen – Reverse Charge oder Drittland
- 12.11.2026 [#159](https://github.com/lautor80/Homeprojekt/pull/159) Euroflex: Kontaktdaten aus eingefügtem Text vorschlagen (#158)
- 12.11.2026 [#160](https://github.com/lautor80/Homeprojekt/pull/160) Euroflex: Screenshots, Fotos und PDFs als Kontaktdaten einfügen (#158)
- 12.11.2026 [#161](https://github.com/lautor80/Homeprojekt/pull/161) Euroflex Auftrag: Grund ohne MwSt als Schaltflächen, Datumsfelder der Stops (#121)
- 12.11.2026 [#167](https://github.com/lautor80/Homeprojekt/pull/167) Euroflex: nach der Auftragsanlage zurück in die Auftragsliste
- 12.11.2026 [#168](https://github.com/lautor80/Homeprojekt/pull/168) Euroflex: Speichern schließt auch bestehende Aufträge
- 12.11.2026 [#170](https://github.com/lautor80/Homeprojekt/pull/170) Euroflex: Empfänger bei der Auftragsanlage mit „laut LFS“ vorbelegt
- 12.11.2026 [#176](https://github.com/lautor80/Homeprojekt/pull/176) Euroflex: Rechnung entfernen mit eigenem Berechtigungsobjekt (#170)
- 14.11.2026 [#238](https://github.com/lautor80/Homeprojekt/pull/238) Euroflex: E-Mail zum Auftrag über Outlook 365 (n8n-Workflow, #235)
- 14.11.2026 [#263](https://github.com/lautor80/Homeprojekt/pull/263) Menü und Begriffe: keine Gruppe „Einstellungen“ im Fachbaum, Euroflex wie TC Oberthal (#232, E5, N7)

**Fehlerbehebung**

- 11.11.2026 [#141](https://github.com/lautor80/Homeprojekt/pull/141) Euroflex (#121): Reverse Charge auf der Rechnung – Grund nach Faktura korrigierbar
- 12.11.2026 [#172](https://github.com/lautor80/Homeprojekt/pull/172) Euroflex Versenden: E-Mail öffnen mit PDF im Anhang
- 12.11.2026 [#173](https://github.com/lautor80/Homeprojekt/pull/173) Euroflex Transportauftrag: Hinweis Auftrags-Nr., Preis VK, Auftragsbedingungen (#170)

### Portalbasis

**Neu und geändert**

- 09.11.2026 Startseite: nur Kacheln mit Absprung, aufgebaut wie die Seitenleiste (Bereich je Stufe 1, Gruppe je Stufe 2), ohne Diagramme
- 09.11.2026 Kopfzeile: hinter dem Organisationsnamen Name und (Benutzername) des angemeldeten Benutzers
- 09.11.2026 Seitenleiste: Berechtigungen in offenen Sitzungen laufend abgleichen
- 09.11.2026 Benutzer löschen, solange keine Buchungen erfolgt sind
- 09.11.2026 #32 Installation: Ablageorte für Sicherungen/Backups in .env und Stacks, Paperless-ngx und n8n optional im selben Stack (install.sh --paperless --n8n), Paperless-DB im Backup
- 09.11.2026 #29 Hallenabrechnung: Protokolle als Tabelle, Teilzahlungen-Button und -Tabelle, Paperless-Block aufgeteilt mit gekürztem Link, gleich hohe Bereiche, Historie nach Tag/Benutzer, Buchungsart als Label
- 09.11.2026 README: Mailversand (Absender = Bearbeiter), Passwort vergessen, Registrierung, Mitgliedsanträge, Produkte
- 09.11.2026 Statistik (#14): neuester Monat zuerst, Administratoren ausblenden, Klick auf Zahl zeigt Benutzer × App
- 09.11.2026 Benutzerpflege: kein Browser-Autofill der Anmeldedaten in Rollen/Startpasswort
- 09.11.2026 Statistik: Typen
- 09.11.2026 Administration: Nutzungsstatistik – Anmeldungen je Benutzer und Monat, Aufrufe je App
- 09.11.2026 Test: Navigation mit „a\|b“-Berechtigungen
- 09.11.2026 Dark Theme: Textfarbe für Seite und Abschnitte, Beispielwerte der Paperless-Zuordnung lesbar
- 09.11.2026 Sicherung: Fortschrittsbalken mit Restdauer, täglicher Export in die Nextcloud
- 09.11.2026 Sicherung: warnen, wenn der Sicherungsordner im Container nicht als Volume eingebunden ist
- 09.11.2026 [#34](https://github.com/lautor80/Homeprojekt/pull/34) Tabellenansicht (wie SE16) in der Administration
- 09.11.2026 [#36](https://github.com/lautor80/Homeprojekt/pull/36) Nach der Anmeldung auf der Startseite landen
- 09.11.2026 [#38](https://github.com/lautor80/Homeprojekt/pull/38) Benutzer: Livesuche im Dialog „Mitglieder zum Vereinsportal einladen“, Doku ergänzt
- 09.11.2026 [#43](https://github.com/lautor80/Homeprojekt/pull/43) Rollen zeitraumbezogen deaktivieren
- 09.11.2026 [#45](https://github.com/lautor80/Homeprojekt/pull/45) Nextcloud-Export: dateiweise Übertragung ohne ZIP, Prüfung der Übertragung (#22)
- 09.11.2026 [#49](https://github.com/lautor80/Homeprojekt/pull/49) Berechtigungskonzept (#46)
- 10.11.2026 [#73](https://github.com/lautor80/Homeprojekt/pull/73) E-Mail-Protokoll als App (Tabelle mit Filter, gesammelt je Person/Vorgang)
- 10.11.2026 [#76](https://github.com/lautor80/Homeprojekt/pull/76) E-Mail-Protokoll: je Zeile „Erneut senden“ mit Absender in CC
- 10.11.2026 [#77](https://github.com/lautor80/Homeprojekt/pull/77) E-Mail-Protokoll: Rückmeldungen aus den Postfächern (unzustellbar, Abwesenheit, Antworten)
- 10.11.2026 [#78](https://github.com/lautor80/Homeprojekt/pull/78) n8n „TCO Maileingang“: Zugangsdaten wie „TCO Mailversand“, zweites Absender-Konto
- 10.11.2026 [#82](https://github.com/lautor80/Homeprojekt/pull/82) Anwender-Anleitungen: Anmeldung und Hallenbuchung
- 10.11.2026 [#108](https://github.com/lautor80/Homeprojekt/pull/108) #82 Anleitung „Halle buchen“: persönliches Du und Vereinslayout im PDF
- 10.11.2026 [#109](https://github.com/lautor80/Homeprojekt/pull/109) #34 Tabellenansicht: Löschen markierter Sätze mit Papierkorb (7 Tage)
- 10.11.2026 [#110](https://github.com/lautor80/Homeprojekt/pull/110) Rollen Mitglied und Hallennutzer: keine Systemrollen mehr, nur Administratoren ändern sie
- 10.11.2026 [#112](https://github.com/lautor80/Homeprojekt/pull/112) #46 Rollenpflege: Matrix mit Prüfungen
- 10.11.2026 [#113](https://github.com/lautor80/Homeprojekt/pull/113) #46 Benutzerverwaltung: App Rollenmatrix und Verprobung für Benutzer
- 11.11.2026 [#120](https://github.com/lautor80/Homeprojekt/pull/120) docs: System- und Prozesslandschaft aus dem Code (#118)
- 12.11.2026 [#156](https://github.com/lautor80/Homeprojekt/pull/156) Imagevideo zum Vereinsportal (#153)
- 12.11.2026 [#179](https://github.com/lautor80/Homeprojekt/pull/179) Weltenwandler: Benutzer wechseln ohne neue Anmeldung
- 12.11.2026 [#207](https://github.com/lautor80/Homeprojekt/pull/207) Windows/Docker Desktop: Windows-Ordner als Ablage, lokale Paperless-Anbindung
- 12.11.2026 [#210](https://github.com/lautor80/Homeprojekt/pull/210) Seitenmenü: neue Aufgaben als roter Tag
- 13.11.2026 [#228](https://github.com/lautor80/Homeprojekt/pull/228) Tabellenansicht: Werte eines Datensatzes ändern
- 14.11.2026 [#233](https://github.com/lautor80/Homeprojekt/pull/233) Prüfung Aufbau der Apps, Einstellungen und Schnittstellen (#232)
- 14.11.2026 [#234](https://github.com/lautor80/Homeprojekt/pull/234) Konzept #232 überarbeitet: Paperless je Bereich, Arbeitsvorrat, Sicherungspunkt
- 14.11.2026 [#236](https://github.com/lautor80/Homeprojekt/pull/236) Konzept #232: Funktionsschalter (F1) aufgenommen
- 14.11.2026 [#237](https://github.com/lautor80/Homeprojekt/pull/237) Arbeitsvorrat absichern: Prüfungen für Verweise und Ereignisquellen (#232, V3)
- 14.11.2026 [#239](https://github.com/lautor80/Homeprojekt/pull/239) Aufräumen ohne Umbau: Menü, Rollenpflege, Icons, Texte, Mailprotokoll (#232)
- 14.11.2026 [#240](https://github.com/lautor80/Homeprojekt/pull/240) Funktionsschalter: Anwendungen, Bereiche, Apps und Funktionen abschaltbar (#232, F1)
- 14.11.2026 [#241](https://github.com/lautor80/Homeprojekt/pull/241) Funktionsschalter: öffentliche Formulare abschaltbar (#232, F1)
- 14.11.2026 [#243](https://github.com/lautor80/Homeprojekt/pull/243) Arbeitsvorrat im Kern: Startseite für alle Anwendungen (#232, V2)
- 14.11.2026 [#245](https://github.com/lautor80/Homeprojekt/pull/245) Arbeitsvorrat: Störungen der Schnittstellen, E-Mail, Dokumenteneingang (#232, V1 Teil 2)
- 14.11.2026 [#247](https://github.com/lautor80/Homeprojekt/pull/247) Paperless je Bereich: eigener Zugang für Euroflex (#232, S5)
- 14.11.2026 [#248](https://github.com/lautor80/Homeprojekt/pull/248) Menü: Gruppe „Mein Bereich“ (#232, N1)
- 14.11.2026 [#249](https://github.com/lautor80/Homeprojekt/pull/249) Eine App „Einstellungen“ mit Kapiteln je Anwendung (#232, E1 Stufe 1–2)
- 14.11.2026 [#251](https://github.com/lautor80/Homeprojekt/pull/251) Schnittstellen: Stand je Zugang, Reiter „SAP“ (#232, S1 Stufe 4, S4)
- 14.11.2026 [#252](https://github.com/lautor80/Homeprojekt/pull/252) Nextcloud: ein Zugang; Vereinsformular in Teilen (#232, S2, E1/S1)
- 14.11.2026 [#259](https://github.com/lautor80/Homeprojekt/pull/259) Einstellungen: alle Logos an einer Stelle (#232, E2)
- 14.11.2026 [#266](https://github.com/lautor80/Homeprojekt/pull/266) Einstellungen: Kapitel „Kontenfindung“ (#232, E4)
- 14.11.2026 [#275](https://github.com/lautor80/Homeprojekt/pull/275) Kopfzeile: aktive Version (Uhrzeit des Codes) neben dem Logo
- 14.11.2026 [#276](https://github.com/lautor80/Homeprojekt/pull/276) Kopfzeile: Knopf „Seite neu laden“ am Logo; index.html ohne Zwischenspeicher
- 14.11.2026 [#278](https://github.com/lautor80/Homeprojekt/pull/278) Aktive Version auch in /api/health und im Benutzermenü
- 15.11.2026 [#284](https://github.com/lautor80/Homeprojekt/pull/284) Push-Nachrichten aufs Handy (Web-Push) mit Auswahl je Art

**Fehlerbehebung**

- 09.11.2026 TabellenPage: Typfehler im CI behoben (Accessor-Funktionen, hAlign Begin)
- 09.11.2026 [#39](https://github.com/lautor80/Homeprojekt/pull/39) #10 Registrierung: E-Mail aus dem Schnellweg fest übernehmen
- 09.11.2026 [#48](https://github.com/lautor80/Homeprojekt/pull/48) Sicherung hängt beim Lesen nach großem Einzelwert (#22)
- 10.11.2026 [#74](https://github.com/lautor80/Homeprojekt/pull/74) E-Mail-Protokoll: Typecheck repariert
- 10.11.2026 [#84](https://github.com/lautor80/Homeprojekt/pull/84) Platz buchen: Abo-Zeile nicht mehr breiter als die Liste
- 10.11.2026 [#87](https://github.com/lautor80/Homeprojekt/pull/87) Dokumenteneingang: neutrale Beispielwerte in Doku und Test
- 10.11.2026 [#111](https://github.com/lautor80/Homeprojekt/pull/111) #34 Tabellenansicht: Refresh nach dem Löschen, Markierung zurücksetzen, Kästchen ohne Dialog
- 11.11.2026 [#119](https://github.com/lautor80/Homeprojekt/pull/119) Login landet immer auf der Startseite; Handy-Darstellung kompakter
- 12.11.2026 [#175](https://github.com/lautor80/Homeprojekt/pull/175) Platz buchen: freie Zeiten mit „Frei“ beschriftet
- 14.11.2026 [#270](https://github.com/lautor80/Homeprojekt/pull/270) Benutzerverwaltung: gespeicherte Variante übernimmt die Sortierung
- 15.11.2026 [#287](https://github.com/lautor80/Homeprojekt/pull/287) Dokumenteneingang: Dialog „Regel zuordnen“ auf dem Telefon wieder schließbar

## Version 0.1

07.11.2026 – 08.11.2026 · KW 45 · 93 Änderungen

Schwerpunkte: TC Oberthal 68 · Euroflex 7 · Portalbasis 18

**Neue Apps:** Mitglieder (`/tco/mitglieder`) · Clubhausabrechnung (`/tco/clubhaus`) · Jugendtraining (`/tco/jugendtraining`) · Sollstellung (`/tco/sollstellung`) · FI Belege (`/tco/fi`) · Hallenabrechnung (`/tco/halle`) · Hallenpreise (`/tco/hallenpreise`) · Stammdaten (`/tco/stammdaten`) · API-Schlüssel (`/admin/api-schluessel`) · Aufträge (`/transport/auftraege`) · Stammdaten (`/transport/stammdaten`) · Meine Mitgliedschaft (`/tco/meine-mitgliedschaft`) · Sperren (`/admin/sperren`) · Sicherung (`/admin/sicherung`) · Paperless-Zuordnung (`/admin/paperless`) · Kontakte (`/transport/kontakte`) · Serienbuchung (`/tco/serienbuchung`) · Platz buchen (`/tco/platz-buchen`) · Platzverwaltung (`/tco/platzverwaltung`) · Meine Trainingszeiten (`/tco/meine-zeiten`) · Vereinsübersicht (`/tco/uebersicht`) · Mitglieder-Analyse (`/tco/analyse`) · Teilnehmer Jugendtraining (`/tco/teilnehmer`) · Beiträge (`/tco/beitraege`) · Einnahmen & Ausgaben (`/tco/finanz`) · Beitragsforecast (`/tco/forecast`) · Jahresabschluss (`/tco/abschluss`) · Kontenstamm (`/tco/konten`) · Dokumenten-Upload (`/tco/upload`)

### TC Oberthal

**Neu und geändert**

- 07.11.2026 TCO Hallenabrechnung: BID-Format vereinheitlicht, Abo als Einzel greift wieder, Sommer-Abos nur Halle
- 07.11.2026 TCO Stammdaten: Webhook-Anmeldung per Benutzer/Passwort, Verbindungsprüfung je Endpunkt
- 07.11.2026 TCO: leerer Zahler am Vertrag („0000000000“ aus SAP) = abweichender Kontoinhaber zahlt
- 07.11.2026 TCO Sollstellung: abweichender Zahler des Mitglieds gilt auch, wenn der Vertrag das Mitglied selbst als Zahler nennt
- 07.11.2026 TCO Mitglieder: Aufnahmebestätigung wie in SAP mit Dokumenttyp Aufnahmeantrag ablegen
- 07.11.2026 TCO: Mitglieder (Port Z2UI5_CL_TCO_MITGLIEDER / ZCL_TCO_MITGLIEDER / ZCL_TCO_MITGLIED_PDF / ZCL_TCO_AUFNAHMEANTRAG)
- 07.11.2026 TCO: Clubhausabrechnung (Port Z2UI5_CL_TCO_CLUBHAUSABR / ZCL_TCO_CLUBHAUS)
- 07.11.2026 TCO: Abrechnung Jugendtraining (Port Z2UI5_CL_TCO_JUGEND_V3 / ZCL_TCO_JT_NACHWEIS)
- 07.11.2026 ZTCO_PORTAL_EXPORT: Desktop als Standardablage
- 07.11.2026 ZTCO_PORTAL_EXPORT: Zahlenformat über typisierte Hilfsvariable (NUMBER = RAW bei ANY nicht erlaubt)
- 07.11.2026 TCO: SAP-Gesamtexport (ZTCO_PORTAL_EXPORT) und ZIP-Import inkl. Reportvarianten
- 07.11.2026 TCO: Sollstellung (Port ZCL_TCO_SOLLSTELLUNG / ZCL_SEPA_PAIN008)
- 07.11.2026 TCO: FI Belege (Port Z2UI5_CL_TCO_FIBUCHUNGEN_V4) mit Storno
- 07.11.2026 Modul tco: Datenmodell, SAP-Übernahme und Hallenabrechnung
- 08.11.2026 Jugendtraining: Monatsfreigabe durch Trainer, Arbeitsvorrat in der Vereinsübersicht
- 08.11.2026 Tabellen ohne Leerzeilen: so viele Zeilen wie Einträge (Issue #17)
- 08.11.2026 Hallenabrechnung: Personenliste mit Statussymbolen statt Text, Teilzahlungen per Knopf
- 08.11.2026 Dokumenten-Upload: Folgeaktion je Dokument, Status-Icon korrigiert
- 08.11.2026 Auswahlfelder: kein automatisches Übernehmen des ersten Eintrags beim Tippen
- 08.11.2026 Test: Berechtigung mit aktivem Mitglied prüfen
- 08.11.2026 Benutzer: Filter standardmäßig 'Aktiv', Zuordnung zu Mitglied/EP3-Kunde je Benutzer, initiale Zuordnung
- 08.11.2026 Benutzer: Status in der Tabelle sperren, Filter aktiv/gesperrt, Einzelanlage aus Mitglied/EP3, Sperre nach Austritt
- 08.11.2026 Clubhausabrechnung: Titel nicht mehr abgeschnitten, Knöpfe brechen in eine zweite Zeile um
- 08.11.2026 Einnahmen und Ausgaben: Monatsverlauf an dritter Stelle, Kartenüberschriften im Dark Mode lesbar
- 08.11.2026 Einnahmen und Ausgaben: Handy-Darstellung
- 08.11.2026 Buchungsdialog: Reservierungsstatus über dem Preis, Hinweis auf Bezahlung per Rechnung
- 08.11.2026 Platzbuchung: Preisaufschlüsselung je Preisklasse, lesbare Dauer-Buttons auf dem Handy
- 08.11.2026 Ablagefeld und Dokumenten-Upload zusammengeführt: gemeinsame Metadaten mit neuem Korrespondenten, Drag & Drop im Upload
- 08.11.2026 EP3-Events: Reinigung/Pflege als Sperrzeit erkennen
- 08.11.2026 Platzbuchung: feste Belegungen (Jugendtraining, Sperrzeiten, EP3-Events) und nur freigegebene Plätze im Kalender
- 08.11.2026 Meine Mitgliedschaft: nur aktive Verträge, eigene Dokumente, Sperre des eigenen Mitglieds
- 08.11.2026 Test angepasst
- 08.11.2026 Meine Mitgliedschaft: Vertragstabelle, Kündigung mit Tagesdatum (31.12. / Jugend 30.09.), Bestätigung als PDF, Ablage und Mailversand
- 08.11.2026 Meine Mitgliedschaft (Selbstauskunft, Kündigung) und Mitglieder als Benutzer anlegen
- 08.11.2026 Test: vollständiger Kundenexport beim zweiten Import
- 08.11.2026 Test: Zählung korrigiert
- 08.11.2026 Test: Buchung vor dem Import anlegen
- 08.11.2026 EP3-Übernahme: Buchungsprüfung in der Massenanlage
- 08.11.2026 EP3-Übernahme nur für Kunden mit Buchung in den letzten 12 Monaten; Filter im Abgleich
- 08.11.2026 Test: Anmeldung per E-Mail
- 08.11.2026 EP3-Kundenimport legt Hallennutzer an (Anmeldename = E-Mail), Anmeldung mit E-Mail-Adresse
- 08.11.2026 EP3-Abgleich: Treffer auch über das zugeordnete Mitglied
- 08.11.2026 Registrierung für Hallennutzer mit Freigabe, EP3-Abgleich und Übernahme der EP3-Kennwörter
- 08.11.2026 Sperren: Test unabhängig von früheren Buchungen
- 08.11.2026 Sperren gegen gleichzeitige Bearbeitung (alle Objekte, Platzbuchung schon bei Auswahl)
- 08.11.2026 Zentrale Paperless-Zuordnung für alle Ablagen (TC Oberthal und Euroflex)
- 08.11.2026 Ablage zum Objekt: Drag & Drop und Screenshots (Strg+V) für FI-Belege, Mitglieder und Euroflex-Aufträge
- 08.11.2026 Platzverwaltung: Typisierung Auswahl/Massenänderung
- 08.11.2026 Platzverwaltung: Platz kopieren, Massenänderung, Raster direkt in der Tabelle
- 08.11.2026 Tennishalle: App „Serienbuchung“ für den Hallenwart (mehrere Plätze, Stunden, Abos)
- 08.11.2026 Platz buchen: vergangene und nicht mehr buchbare Zeiten grau, gebuchte Stunden bleiben sichtbar
- 08.11.2026 Navigation: Ablagefeld für Dateien (Drag & Drop → Paperless) unten in der linken Leiste
- 08.11.2026 Hallenabrechnung: Personenliste am linken Rand, jede Rechnung mit Status im Listeneintrag
- 08.11.2026 FI-Belege: Bankimport nur für hinterlegte Bankkonten, eigene manuelle Buchung
- 08.11.2026 Hallenabrechnung: Dialog „Automatische Zuordnung“ neu gestaltet
- 08.11.2026 Platzbuchung: Typisierung für den Typecheck
- 08.11.2026 Tennishalle: Apps „Platz buchen“ und „Platzverwaltung“ (Freiplätze und Halle)
- 08.11.2026 Abrechnung Jugendtraining: eigener Reiter „Trainer“ (inkl. Zuordnung Portal-Benutzer)
- 08.11.2026 Jugend: App „Meine Trainingszeiten“ – Rückmeldung der Trainer per Handy
- 08.11.2026 Jahresabschluss: Bäume starten eingeklappt
- 08.11.2026 Jahresabschluss: Abschnitte untereinander statt überlappend nebeneinander
- 08.11.2026 Test Teilnehmer-PDF: Datenbankzugriff über DB des Moduls
- 08.11.2026 Teilnehmer Jugendtraining: PDF-Ansicht im Vereinslayout
- 08.11.2026 Menü TC Oberthal neu gegliedert (Einstellungen, Mitglieder, Jugend, Tennishalle, Clubhaus, Finanzen)
- 08.11.2026 Datenschutz: Bankdaten von Personen nur mit Berechtigung im Klartext
- 08.11.2026 TCO: fehlende SAP-Apps übernommen (Vereinsübersicht, Beiträge, Forecast, E&A, Kontenstamm, Jahresabschluss, Analyse, Teilnehmer, Upload)

**Fehlerbehebung**

- 08.11.2026 Review: kritische Befunde behoben (Vereinsdaten aus dem Repo, Dokumentzugriff, TRUST_PROXY, restore.sh)
- 08.11.2026 [#7](https://github.com/lautor80/Homeprojekt/pull/7) TCO Hallenabrechnung: offene Termine bezahlter Abos beim EP3-Import nachträglich sperren

### Euroflex

**Neu und geändert**

- 07.11.2026 Euroflex: Lademeter übernehmen (Import, Auftrag, Transportauftrag), Import mit Echtdaten geprüft
- 07.11.2026 Modul transport: Euroflex-Auftragsverwaltung (Port von ZEU_AUFTRAG)
- 08.11.2026 Kontaktauswahl: Typkorrektur
- 08.11.2026 Euroflex Auftrag: Name des gewählten Kontakts in den Auswahlfeldern anzeigen
- 08.11.2026 Test: Variablennamen
- 08.11.2026 Euroflex: Rechnungs-PDF als ZUGFeRD 2.3 / Factur-X (EN 16931) – PDF/A-3 mit eingebetteter factur-x.xml
- 08.11.2026 Euroflex: App „Kontakte“ im Layout der Mitglieder

### Portalbasis

**Neu und geändert**

- 07.11.2026 Seitenleiste dreistufig: Modul > Bereich > App, Stufe 3 und Administration eingerückt
- 07.11.2026 Installation über Portainer, standardmäßig alle Module
- 07.11.2026 Basis: API-Schlüssel je Projekt/Modul für Fremdsysteme
- 07.11.2026 Portalbasis 0.1.0: Kern, Beispielmodul, Installation
- 08.11.2026 Sicherung: Vollständigkeitsprüfung, bereichsübergreifende Verweise bei Teil-Rücksicherung, Systemrollen danach
- 08.11.2026 Rollen: zugeordnete Benutzer anzeigen und entziehen, Löschen direkt in der Liste
- 08.11.2026 n8n-Workflow für den EP3-Import inkl. Kennwort-Hashes (docs/n8n)
- 08.11.2026 Registrierung: Typkorrekturen
- 08.11.2026 Sperren: Typkorrektur Fehlerbehandlung
- 08.11.2026 Sicherung: Export und Import als ZIP mit XML-Dateien
- 08.11.2026 Sicherung: Typisierung
- 08.11.2026 Administration: Sicherung und Rücksicherung aller Daten und Einstellungen (alle Anwendungen)
- 08.11.2026 Paperless-Zuordnung: Standardfelder nach dem Upload erneut setzen; Test angepasst
- 08.11.2026 Pdf: nur gesetzte Metadaten und Sprache übergeben
- 08.11.2026 Ablage: useRef mit Startwert
- 08.11.2026 Navigation: Unterpunkte standardmäßig eingeklappt
- 08.11.2026 Rollenpflege: Berechtigungen nach Menübereich und App gegliedert
- 08.11.2026 Oberfläche: Fiori-Gestaltungsschicht (Launchpad, Objektkopf, Abschnitte, Master/Detail, Hell/Dunkel)
