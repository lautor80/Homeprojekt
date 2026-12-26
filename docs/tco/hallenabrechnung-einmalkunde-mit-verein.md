# Rechnungen verwalten: Einmalkunde mit Verein/Firma und Anschrift

Für Rechnungen an Empfänger, die weder Mitglied noch EP3-Kunde sind (z. B. ein anderer Verein, der ein Gerät kauft), lässt sich ein
**Einmalkunde** mit vollständiger Anschrift erfassen:

```
RECHNUNG AN
VTC 1892 Reichenbach e.V.      (Verein/Firma, fett)
Sascha Ruppert                 (Ansprechpartner, ohne Anrede)
Wiesenweg 16a
08468 Heinsdorfergrund
```

- **Datenbank:** `tco.kunden.firma` (Migration `206_kunden_firma.sql`). Kontaktdaten (`Kontakt.firma`, `kommunikation.ts`) lesen die Firma mit.
- **Erfassung:** Dialog *Rechnung ohne Buchung* → **Neuer Kunde**: Verein/Firma, Vorname, Nachname, E-Mail, Straße, PLZ, Ort, Telefon. Pflicht ist
  Nachname **oder** Firma (`kundeBereinigen` in `halle/sammel.ts`); ohne Namen gilt die Firma als Anzeigename (`kundenName`).
- **Nachträglich ändern:** Objektkopf der Person → **Anschrift bearbeiten** (nur Kunden aus dem Portal, Kundennummer ab 90.000.000;
  `PUT /halle/kunde/:adrnr`, Recht `tco.halle:edit`, Änderungsbeleg über `change`). Mitglieder und EP3-Kunden werden dort abgewiesen.
- **Druck:** `anschriftZeilen` in `halle/pdf.ts` – mit Firma vier Zeilen (Firma, Ansprechpartner, Straße, PLZ Ort), sonst wie bisher Anrede + Name.
- **Paperless:** Korrespondent ist die Firma, sonst „Nachname Vorname“ (`korrespondentName` in `halle/versand.ts`). Die E-Mail-Anrede bleibt beim Vornamen.
- **Tests:** `server/test/tco_halle_anschrift.test.ts`, `server/test/tco_halle.test.ts` (Einmalkunde mit Verein/Firma).

**Dankessatz nur bei Hallenmiete:** „Vielen Dank für Ihre Buchung in unserer Tennishalle.“ steht nur auf Rechnungen mit Hallenmiete – einer
Position aus einer Hallenbuchung (EP3) oder mit einem Hallenpreis-Produkt (Abo 001/002/003/011, Einzelbuchung 005/006/007/012/010).
Rechnungen nur mit sonstigen Produkten (z. B. Geräteverkauf, Schlüssel, Winterhallenrunde) beginnen direkt mit dem Zahlungshinweis
(`hatHallenmiete` in `halle/pdf.ts`, Test `tco_halle_anschrift.test.ts`).
