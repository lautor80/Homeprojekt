# Gutscheine und Zehnerkarten

fertig (Menü **Tennishalle → Gutscheine**, `/tco/gutscheine`, und **Mein Bereich → Meine Gutscheine**, `/tco/meine-gutscheine`; Migration `156_gutscheine.sql`, Code `modules/tco/server/gutschein` und `modules/tco/web/gutschein`; Änderungsbelege unter *Gutschein bzw. Zehnerkarte*, der Einlösecode erscheint dort nur maskiert).

**Rechte:** `tco.gutschein:display` ansehen – vorbelegt für alle, die die Hallenabrechnung sehen –, `tco.gutschein:edit` ausstellen, zuordnen, Zahlung vermerken, stornieren, Erlöskonto festlegen – vorbelegt für alle mit `tco.halle:edit` –, `tco.gutschein:einloesen` eigenes Guthaben sehen und Codes einlösen – vorbelegt für die Rollen *Mitglied* und *Hallennutzer* und jede Rolle, die Plätze bucht.

**Zwei Arten:** **Gutschein** (Wert in Euro, Nummer `G-JJJJ-nnn`) und **Zehnerkarte** bzw. Stundenkarte (Guthaben in Stunden, Nummer `Z-JJJJ-nnn`; „Zehnerkarte“ heißt sie bei genau 10 Stunden). **Gültig** bis zum Ende des dritten Jahres nach der Ausstellung – als Vorschlag, je Gutschein änderbar.

**Ausstellen** (Knöpfe *Gutschein* / *Zehnerkarte*): Wert bzw. Stunden, Verkaufspreis, *für*, *von*, Widmung, *gültig bis*, Erlöskonto (Vorschlag aus *Erlöskonto*, muss im Kontenstamm stehen), Zahlung (noch offen oder heute bar / Überweisung / Rechnung / verschenkt) und wahlweise gleich die Person. Das Portal vergibt Nummer und **Einlösecode** (drei Gruppen mit je vier Zeichen, ohne verwechselbare Zeichen) und zeigt den **Gutschein als PDF im Vereinslayout** (A4 quer: oranges Feld mit Logo, Platzlinien und Ball, Wert groß, *für*/*von*/Widmung, Einlösecode und QR-Code). Den Code und das PDF sieht nur, wer ausstellen darf.

**Einlösen:** Der Empfänger gibt den Code unter *Mein Bereich → Meine Gutscheine* ein oder scannt den QR-Code (öffnet die Seite mit vorbelegtem Code; ohne Anmeldung führt die Anmeldeseite danach dorthin). Eingelöst wird immer für die Person der Anmeldung (Mitglied oder Hallennutzer), ein Code nur einmal. Die Verwaltung kann einen Gutschein auch direkt einer Person **zuordnen** – und umhängen, solange nichts davon auf gedruckten oder versendeten Rechnungen verrechnet ist.

**Verrechnung in der Hallenrechnung** (automatisch, `gutscheineVerrechnen` in `modules/tco/server/halle/daten.ts`, Regeln in `modules/tco/server/gutschein/regeln.ts`): Sobald Buchungen der Person auf eine Rechnung kommen, setzt das Portal je Gutschein **eine eigene Rechnungsposition mit negativem Betrag** dazu – „Zehnerkarte Z-2026-003: 2,5 Std. eingelöst“ bzw. „Gutschein G-2026-007 eingelöst“. Der Rechnungsbetrag ist die Summe aller Positionen, die Summe stimmt also in Ansicht, PDF und Kontierung.

- **Zehnerkarte:** je gespielter Stunde eine Stunde vom Guthaben, **egal zu welchem Tarif**; gutgeschrieben wird genau der Preis dieser Zeit. Abo-Positionen (eine Position für die ganze Serie) zählen dafür nicht.
- **Gutschein:** höchstens der Betrag, der nach den Zehnerkarten noch offen ist – auch auf Abo-Positionen. Der Rest bleibt als Guthaben stehen.
- Verrechnet wird nur gegen **Buchungen**; manuelle Positionen (Pfand, Bälle, Gutschriften) bleiben außen vor. Zuerst gilt, was zuerst verfällt; eine Buchung nach *gültig bis* wird nicht verrechnet.
- Die Verrechnung wird **bei jeder Änderung der Buchungen neu gebildet** (zuordnen, Position entfernen) und auch, wenn ein Gutschein eingelöst, zugeordnet oder storniert wird – dann für alle Rechnungen der Person *in Bearbeitung*. Wird eine Buchung entfernt, kommt das Guthaben zurück. Die Einlösung selbst lässt sich nicht von Hand entfernen oder ändern.
- **Versendete oder bezahlte Rechnungen bleiben, wie sie sind** – der Verbrauch darauf ist fest.
- Eine Rechnung, die durch Guthaben auf 0 € kommt, wird wie jede andere gedruckt und versendet; die Hallen-Lastschrift zieht sie nicht ein („Kein Betrag zum Einzug“), und ohne Betrag gibt es keinen GiroCode.

**Buchhaltung:** Der **Verkauf** ist die Einnahme auf dem Erlöskonto des Gutscheins – er wird hier nur vermerkt (*bezahlt am*, Zahlart) und in *FI Belege* auf dieses Konto gebucht. Die **Einlösung** steht als Minuszeile auf **demselben Konto**; die Aufteilung der Rechnung je Erlöskonto (Bankimport, Kontierungsvorschlag) weist sie getrennt von der Hallenmiete aus. So wird nichts doppelt als Erlös gezählt.

**Stornieren** (mit Grund): Der Gutschein gilt nicht mehr und wird nicht mehr gedruckt; auf Rechnungen *in Bearbeitung* verschwindet die Einlösung, auf festen bleibt sie. *Meine Gutscheine* zeigt je Gutschein Wert, Verbrauch und Rest; die Verwaltung sieht im Detail den **Verbrauch je Rechnung**.

Noch offen: der Online-Kauf (hängt an der Online-Zahlung, Issue #558).

Tests: `server/test/tco_gutschein_regeln.test.ts` (Verrechnung, Code, Gültigkeit), `server/test/tco_gutschein.test.ts` (Datenbank).
