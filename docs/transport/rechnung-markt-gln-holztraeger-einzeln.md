# Rechnung: belieferter Markt mit GLN und Holzträger einzeln (Globus)

Stand 2026-12-15. Das Layout der Rechnung bleibt unverändert (Kopf, Spalten POS. / AUFTRAG / ROUTE / NETTO, Summen,
Zahlungsblock, Fußzeile). Nur der **Inhalt** richtet sich nach der Auftragsart.

## Was auf der Rechnung steht

| Auftragsart | Spalte ROUTE | Spalte NETTO |
|---|---|---|
| **Frachtauftrag** | wie bisher: Ladeort / Lieferort mit Datum | Betrag des Auftrags |
| **Holzträgerauftrag** | „Transportleistung“ bzw. **„Lieferung an [Markt]“** mit Anschrift und GLN, darunter **jeder Holzträger einzeln**: „150 x 6er Holzträger geflammt à 4,70 €“ und rechts der Positionspreis | Summe des Auftrags |

- **Lieferung an [Markt]** erscheint, wenn am Holzträgerauftrag ein **abweichender Rechnungsempfänger** eingetragen ist, der nicht
  der Kunde ist (Globus: Kunde = Markt, z. B. Globus Plattling; Rechnungsempfänger = Globus Handelshof St. Wendel). Der Markt ist
  der **Kunde** des Auftrags – Anschrift und GLN kommen aus seinem Kontakt. Bei einer Sammelrechnung steht in jeder Zeile ihr Markt.
- **Holzträger einzeln:** jede Holzträgerzeile mit Menge ≥ 1 (auch Europalette, Dieselzuschlag – das sind Produkte unter
  *Produkte und Wertelisten*). Ein **Frachtpreis EK** am Holzträgerauftrag (Preis an den Kunden) steht als eigene Zeile „Fracht“.
  Ergeben die Zeilen nicht genau den Nettobetrag des Auftrags (z. B. Altauftrag aus SAP mit abweichendem Betrag), bleibt es bei der
  bisherigen Sammelzeile.
- **GLN des Rechnungsempfängers** steht als letzte Zeile der Anschrift, wenn sie im Kontakt gepflegt ist (beide Auftragsarten).
- **Ihre Referenz** im Infoblock entfällt, wenn der Auftrag keine Bestellnummer hat (Einzelrechnung). Sammelrechnungen zeigen
  weiter „n Bestellungen“.

Die Auftragsart ist nicht gespeichert: ein Auftrag ohne Lade-/Entladestellen, aber mit Holzträgermengen, ist ein
Holzträgerauftrag (`auftragsTyp`, `modules/transport/server/data.ts`).

## E-Rechnung (ZUGFeRD im PDF und XRechnung)

- Holzträgerauftrag: eine Rechnungszeile je Holzträger (Menge BT-129, Einzelpreis BT-146, Produktschlüssel als Artikelnummer),
  Auftrag und Markt im Positionstext.
- **Lieferort** (BG-13): gingen alle Aufträge der Rechnung an denselben Markt, steht er als Lieferort mit **GLN** (BT-71,
  schemeID 0088), Name (BT-70) und Anschrift (BG-15) im Kopf – XRechnung `cac:Delivery/DeliveryLocation`, ZUGFeRD
  `ram:ShipToTradeParty`. Bei mehreren Märkten nur im Positionstext.
- GLN des Rechnungsempfängers wurde schon vorher übertragen (BT-46).

## Pflege

Kontakte → Kontakt des Markts bzw. der Zentrale → Feld **GLN** (13 Stellen). Am Holzträgerauftrag Kunde = Markt,
*abw. Rechnungsempfänger* = Zentrale.

## Code

`modules/transport/server/rechnung-inhalt.ts` (Lieferort, Einzelzeilen – gemeinsam für PDF und E-Rechnung),
`server/pdf/rechnung.ts`, `server/xrechnung.ts`, `server/zugferd.ts`. Tests: `server/test/transport_rechnung_inhalt.test.ts`,
Globus-Fall in `server/test/transport.test.ts`. Skizze: Projektordner `Konzepte/euroflex-globus/mockup-2.html`.
