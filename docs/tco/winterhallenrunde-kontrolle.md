# Kontrolle Winterhallenrunde

**Wo:** Tennishalle → Hallenabrechnung, Schaltfläche **Kontrolle Winterhallenrunde** (Funktion `tco.halle.winterkontrolle`, Recht `tco.halle:display`).

Die Kontrolle zeigt **alle eingesetzten Spieler** der eigenen Mannschaften in der Winterhallenrunde (1.10. bis 30.4.) – auch gemeldete
Spieler, die **kein Mitglied** sind (gekennzeichnet). Spieler des Gegners und Jugendmannschaften erscheinen nie (dieselbe Logik wie
*Rechnungen ohne Hallenbuchung → Aus Spielbericht*, siehe [rechnung-ohne-hallenbuchung-aus-spielbericht.md](rechnung-ohne-hallenbuchung-aus-spielbericht.md)).
Gezählt werden nur Spieltage mit Spielbericht.

## Aufbau (Torsten 13.12.2026: „erst je Spieler, dann je Spieltag“)

1. **Alle Einsätze je Spieler:** Mannschaft, Spieltage, Einzel, Doppel, davon abgerechnet / offen / ausgelassen, Betrag, bezahlt und die
   Rechnungen (Klick öffnet die Rechnung in der Hallenabrechnung; „an …“ nennt den Hauptzahler). Darunter die Gesamtsumme.
2. **Je Spieltag mit Status:** Kopf mit Datum, Mannschaft, Begegnung und Stand des Spieltags (noch nicht / teilweise abgerechnet,
   abgerechnet, abgerechnet und bezahlt), Absprung zum Spielbericht und – solange offen – „jetzt abrechnen“. Je Spieler: Einsätze,
   Betrag, Rechnung, Rechnung an (mit „(Hauptzahler)“), Status der Rechnung (In Bearbeitung, Versendet, Bezahlt …) bzw. *offen* oder
   *ausgelassen* mit Grund, bezahlt am.

Oben Kennzahlen (Spieler, Einsätze, abgerechnet, offen, ausgelassen, Betrag, davon bezahlt); Filter Saison, Mannschaft, *nur offene*,
*nur Nichtmitglieder* – die Filter wirken auf beide Teile, auf Ausdruck und Excel.

**Drucken** öffnet eine Druckansicht (A4 quer, ohne Farben lesbar) in derselben Reihenfolge; über den Druckdialog des Browsers auch als
PDF speicherbar. **Excel** lädt beide Teile als CSV (Semikolon, für Excel).

## Woher der Stand kommt

- **Beim Abrechnen gespeichert** (`tco.sb_verrechnung`, Migration 198): Der Dialog *Rechnungen ohne Hallenbuchung* gibt beim Buchen eines
  Spieltags je Spieler den Schlüssel aus dem Spielbericht mit (`spieler`, `spielerName` je Empfänger). Gespeichert werden Rechnung,
  Position, Betrag, abgerechnete Person und Hauptzahler. Wer auf *Auslassen* steht, wird mit dem **Grund** gespeichert (neues Feld in der
  Zeile, z. B. „zahlt Heimatverein“).
- **Ältere Abrechnungen** (vor dieser Auswertung): Zuordnung über den Positionstext „Spielbericht <Datum> <Heim> - <Gast>“ und den Namen
  (Rechnungsempfänger bzw. „für <Name> – …“ bei Hauptzahlern); im Bericht „über Text zugeordnet“, im Ausdruck mit *.
- Spieltag verrechnet, Spieler nirgends gefunden: *ausgelassen* („bei der Abrechnung des Spieltags nicht übernommen“).
- Wird eine abgerechnete Position später gelöscht, steht der Einsatz wieder auf *offen* mit Hinweis.

Datenauskunft: `sb_verrechnung` (abgerechnete Person) und `sb_verrechnung_zahler` (Hauptzahler) im Register.

Technik: `modules/tco/server/halle/winterkontrolle.ts` (`winterKontrolle`), Route `GET /halle/winterkontrolle?saison=`,
Oberfläche `modules/tco/web/WinterKontrolle.tsx`, Druckseite `modules/tco/web/winterKontrolleDruck.ts`. Test in `server/test/tco_halle.test.ts` („Kontrolle Winterhallenrunde“).
