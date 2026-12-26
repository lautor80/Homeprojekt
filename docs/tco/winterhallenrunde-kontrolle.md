# Kontrolle Winterhallenrunde

**Wo:** Tennishalle → Rechnungen verwalten, Schaltfläche **Kontrolle Winterhallenrunde** (Funktion `tco.halle.winterkontrolle`, Recht `tco.halle:display`).

Die Kontrolle zeigt **alle eingesetzten Spieler** der eigenen Mannschaften in der Winterhallenrunde (1.10. bis 30.4.) – auch gemeldete
Spieler, die **kein Mitglied** sind (gekennzeichnet). Spieler des Gegners und Jugendmannschaften erscheinen nie (dieselbe Logik wie
*Rechnungen ohne Hallenbuchung → Aus Spielbericht*, siehe [rechnung-ohne-hallenbuchung-aus-spielbericht.md](rechnung-ohne-hallenbuchung-aus-spielbericht.md)).
Gezählt werden Spieltage mit Spielbericht und – ohne Bericht – Spieltage, die nur über Rechnungspositionen „Winterhallenrunde <Datum>“ bekannt sind.

## Aufbau (Torsten 13.12.2026: „erst je Spieler, dann je Spieltag“)

1. **Alle Einsätze je Spieler:** Mannschaft, Spieltage, Einzel, Doppel, davon abgerechnet / offen / ausgelassen / keine Rechnung gefunden, Betrag, bezahlt und die
   Rechnungen (Klick öffnet die Rechnung in der App „Rechnungen verwalten“; „an …“ nennt den Hauptzahler). Darunter die Gesamtsumme.
2. **Je Spieltag mit Status:** Kopf mit Datum, Mannschaft, Begegnung und Stand des Spieltags (noch nicht / teilweise abgerechnet,
   abgerechnet, abgerechnet und bezahlt), Absprung zum Spielbericht und – solange offen – „jetzt abrechnen“. Je Spieler: Einsätze,
   Betrag, Rechnung, Rechnung an (mit „(Hauptzahler)“), Status der Rechnung (In Bearbeitung, Versendet, Bezahlt …) bzw. *offen* oder
   *ausgelassen* mit Grund, bezahlt am.

Oben Kennzahlen (Spieler, Einsätze, abgerechnet, offen, ausgelassen, Betrag, davon bezahlt); Filter Saison, Mannschaften, *nur offene*,
*nur Nichtmitglieder* – die Filter wirken auf beide Teile, auf Ausdruck und Excel.

**Mannschaften** (Torsten 14.12.2026: „auch nach 1er und 2ter Mannschaft, Mehrfachauswahl“): Die Mannschaft trägt die Nummer der eigenen
Mannschaft in römischen Ziffern – Konkurrenz aus der Liga plus Nummer aus dem eigenen Mannschaftsnamen, z. B. „Herren 30 VL“ mit
„SG Altenk./Oberthal 2“ → **Herren 30 II**, „TC Oberthal 1“ in der Damen-Liga → **Damen I**; ohne Nummer im Namen nur die Konkurrenz.
Im Filter sind mehrere Mannschaften wählbar (leer = alle). Spieltage nur aus Rechnungen bekommen die Nummer aus den Mannschaften
ihrer Spieler, wenn sie eindeutig ist. Druck: `GET /halle/winterkontrolle/pdf?mannschaften=Herren 30 I|Herren 30 II` (mit „|“ getrennt).

**Drucken** zeigt den Ausdruck als PDF im TCO-Layout (DIN A4 hoch: oranges Kopfband mit Logo, Kennzahlen, Karten, Folgekopf und
Fußzeile des Vereins) in derselben Reihenfolge und mit denselben Filtern; aus der PDF-Ansicht drucken, herunterladen oder teilen.
Das PDF erzeugt der Server (`GET /api/m/tco/halle/winterkontrolle/pdf?saison=…&mannschaft=…&nurOffen=1&nurGaeste=1`). **Excel** lädt beide Teile als CSV (Semikolon, für Excel).

## Spieltage ohne Spielbericht und eigene Mannschaften (13.12.2026)

- **Gespielte Spieltage ohne Spielbericht** (oder mit leerem Bericht) stehen oben als Hinweis und im Ausdruck als Abschnitt 3 – mit Absprung
  zum Spielbericht. Ohne Bericht sind die eingesetzten Spieler nicht bekannt; vorher fehlten solche Spieltage unbemerkt. Heimspiele trägt
  der Mannschaftsführer ein, Auswärtsspiele kommen aus nuLiga (siehe [spielberichte.md](spielberichte.md)).
- **Eigene Mannschaft trotz abweichendem Vereinsnamen:** Steht in den Stammdaten „TC Oberthal e.V.“ (oder mit Gründungsjahr bzw.
  „Tennisclub“), galten nur noch Spielgemeinschaften als eigene Mannschaft – „TC Oberthal 1“ und damit auch die Damen fehlten in der
  Kontrolle **und** in *Aus Spielbericht*. `vereinsKern()` in `halle/spieltag-anteile.ts` vergleicht jetzt ohne Rechtsform und Jahr.

## Woher der Stand kommt

- **Beim Abrechnen gespeichert** (`tco.sb_verrechnung`, Migration 198): Der Dialog *Rechnungen ohne Hallenbuchung* gibt beim Buchen eines
  Spieltags je Spieler den Schlüssel aus dem Spielbericht mit (`spieler`, `spielerName` je Empfänger). Gespeichert werden Rechnung,
  Position, Betrag, abgerechnete Person und Hauptzahler. Wer auf *Auslassen* steht, wird mit dem **Grund** gespeichert (neues Feld in der
  Zeile, z. B. „zahlt Heimatverein“).
- **Ältere Abrechnungen** (vor dieser Auswertung): Zuordnung über den Positionstext „Spielbericht <Datum> <Heim> - <Gast>“ und den Namen
  (Rechnungsempfänger bzw. „für <Name> – …“ bei Hauptzahlern); im Bericht „über Text zugeordnet“, im Ausdruck mit *.
- **Zuordnung über das Erlöskonto 8009** (Torsten 13.12.2026: „alle Buchungen seit dem 1.10. sind auf 8009 und den Namen sauber
  zuzuordnen“): Für jeden Einsatz, der danach noch nicht feststeht, sucht die Kontrolle eine Rechnungsposition der Saison
  (1.10. bis 30.9., Positionsdatum, ersatzweise Anlagedatum der Rechnung) mit Betrag über 0 und Erlöskonto **8009** (Konto der Position,
  ersatzweise das des Produkts) und passendem **Namen**: Rechnungsempfänger (Name oder Adressnummer des Mitglieds) bzw. bei Hauptzahlern
  der Name aus „für <Name> – …“. Jede Position zählt nur für **einen** Einsatz. Reihenfolge: zuerst Positionen, deren Text das Datum des
  Spieltags nennt (z. B. „28.11.“), dann die älteste freie Position ab dem Spieltag, sonst die älteste freie überhaupt. Im Bericht
  „über Konto 8009 zugeordnet“, im Ausdruck mit **, in Excel Spalte „zugeordnet über“.
- **Spieltag mit Bericht, Position auf anderem Konto** (Torsten 14.12.2026): Nach der Zuordnung über 8009 gilt für noch offene Einsätze
  auch eine Position „Winterhallenrunde <Datum>“ mit **genau dem Datum** des Spieltags und dem Namen der Person – egal auf welchem Konto
  (z. B. 8003, Produkt 093). Im Bericht „über Text zugeordnet“, im Ausdruck mit *.
- **Spieltage ohne Spielbericht, nur aus Rechnungen** (Torsten 14.12.2026: „07.11., 17.10. und 14.11. sind abgerechnet“): Spieltage, die
  vor dem Import aus nuLiga abgerechnet wurden, stehen nicht unter Spielberichte – ihre Positionen lauten „Winterhallenrunde <Datum>“
  (z. B. „Winterhallenrunde HE40 7.11.2026“, „Winterhallenrunde Sa. 24.10.2026“) und liegen meist auf **8003** (Produkt 093). Nach den
  Stufen oben fasst die Kontrolle jede noch freie Position der Saison mit „Winterhallenrunde“ und einem Datum im Text – **egal auf welchem
  Konto** – zu einem Spieltag dieses Datums zusammen (Person = Rechnungsempfänger bzw. „für <Name> – …“). Mannschaft: aus dem Text
  („HE40“ → Herren 40, „Damen“, …), sonst die häufigste Mannschaft der Spieler in Spieltagen mit Bericht, sonst ein Termin ohne Bericht
  am selben Tag, sonst „unbekannt“. Nicht berücksichtigt: Jugend im Text (z. B. „U15“), Tage mit Spielbericht (dort gelten die Stufen
  oben) und Daten außerhalb 1.10. bis 30.4. Im Bericht „ohne Spielbericht“ statt Absprung und „(aus Rechnungsposition)“, im Ausdruck
  mit ***, in Excel „Rechnungsposition (ohne Spielbericht)“. Einzel und Doppel sind dabei nicht bekannt (–). Positionen ohne Datum im
  Text ordnet die Stufe *Konto 8009* nicht mehr einem anderen Spieltag zu, wenn ihr Text ein anderes Datum nennt.
- **keine Rechnung gefunden:** Spieltag ist verrechnet, für den Spieler gibt es aber weder eine gespeicherte Abrechnung noch eine passende
  Position. Das heißt **nicht** „bezahlt“ und nicht „bewusst ausgelassen“. *Ausgelassen* steht nur noch, wenn im Dialog ausdrücklich
  *Auslassen* gewählt wurde (mit Grund).
- **Grenzen der Zuordnung über das Konto:** Das Konto steht fest im Programm (`WINTER_KONTO` in `halle/winterkontrolle.ts`), es ist keine
  Einstellung. Eine Sammelposition für mehrere Spieltage (eine Zeile, Menge 3) deckt nur **einen** Einsatz. Zahlt ein Hauptzahler ohne
  „für <Name>“ im Text, wird die Position ihm selbst zugerechnet, nicht dem Kind. Abweichende Schreibweisen des Namens auf der Rechnung
  werden nicht erkannt. Welche Position zu welchem Spieltag gehört, ist bei Positionen ohne Datum im Text eine Annahme (Reihenfolge) –
  die Summe je Spieler stimmt, die Zeile je Spieltag kann vertauscht sein.
- Wird eine abgerechnete Position später gelöscht, steht der Einsatz wieder auf *offen* mit Hinweis.

Datenauskunft: `sb_verrechnung` (abgerechnete Person) und `sb_verrechnung_zahler` (Hauptzahler) im Register.

Technik: `modules/tco/server/halle/winterkontrolle.ts` (`winterKontrolle`), Route `GET /halle/winterkontrolle?saison=`,
Oberfläche `modules/tco/web/WinterKontrolle.tsx`, Filter und Summen (gemeinsam für Anzeige, Excel und Ausdruck) `modules/tco/server/halle/winterkontrolle-sicht.ts`, Ausdruck `modules/tco/server/halle/winterkontrolle-pdf.ts`. Test in `server/test/tco_halle.test.ts` („Kontrolle Winterhallenrunde“).

## Preis ohne Rechnung und grüner Haken (14.12.2026)

- **Preis ohne Rechnung:** Für jeden Einsatz ohne Rechnung (offen, ausgelassen, keine Rechnung gefunden) steht in der Spalte
  *Betrag* grau und kursiv der Preis, den der Spieler nach den Hallenpreisen zu tragen hätte: Preis des Produkts für Spieltage
  der Winterhallenrunde (Einstellungen → Tennishalle → Abrechnung, Vorgabe 400) am Tag des Spiels, nach Einsätzen auf alle
  Spieler des Spieltags verteilt – dieselbe Rechnung wie bei „Aus Spielbericht“. Je Spieler steht die Summe in der Spalte
  *ohne Rechnung*; im Ausdruck in Klammern. Der Wert zählt nie zu *abgerechnet* oder *bezahlt*. So hilft die Liste auch den
  Mannschaftsführern der Mannschaften, die nicht über den Verein abgerechnet werden. Spieltage ohne Spielbericht haben keinen
  solchen Preis (Einsätze unbekannt); ohne Preis am Produkt bleibt die Spalte leer. Liegt ein Spieltag vor dem ersten
  Gültigkeitsbeginn des Produkts, gilt dessen erster Preis.
- **Grüner Haken:** Vor dem Namen steht ein grüner Haken, wenn alle Rechnungen des Spielers bezahlt sind (mindestens eine
  Rechnung, keine unbezahlte darunter). Im Ausdruck ist dann der Betrag unter *bezahlt* grün, in Excel gibt es die Spalte
  *alles bezahlt*.

## Noch offener Betrag je Spieler (16.12.2026)

- Neue Spalte **noch offen** (Anzeige, Excel, Ausdruck „OFFEN €“) und Kennzahl oben: je Spieler, was insgesamt noch zu zahlen ist –
  unbezahlte Rechnungen (*Betrag* − *bezahlt*) plus Preis laut Hallenpreis für Einsätze, die noch nicht abgerechnet sind (Stand *offen*).
  Ausgelassene Einsätze und „keine Rechnung gefunden“ zählen nicht. Summe in der Gesamtzeile. Berechnung in `winterkontrolle-sicht.ts`.
