# Hallenrechnung → Buchung über mehrere Preisklassen

Reicht eine Buchung über zwei (oder mehr) Preisklassen, z. B. 13:00–14:30 mit Tagespreis bis 14:00 und Abendpreis danach, bleibt sie **eine Position**, zeigt aber statt eines Durchschnittspreises die **Aufteilung je Preisklasse**: im Rechnungs-PDF Unterzeilen mit Preisklasse, Uhrzeit, Stundenpreis, Stunden und Teilbetrag (die Hauptzeile hat dann keinen Einzelpreis, nur Gesamtstunden und Summe), in *Hallenabrechnung* in der Spalte *Einzelpreis* („1 × 12,00 € + 0,5 × 16,00 €“, Details im Tooltip) und unter *Meine Rechnungen*. Berechnet wird mit derselben minutengenauen Preislogik wie bisher (`positionAufteilen` in `modules/tco/server/halle/preis.ts`); Rundungscent gehen an den größten Teil, damit die Teile genau den Positionsbetrag ergeben.

Ergeben die heutigen Preise nicht mehr den gespeicherten Betrag (Preise nach der Zuordnung geändert), bleibt es bei der bisherigen Anzeige. Test `server/test/tco_rechnung_preisaufteilung.test.ts`
