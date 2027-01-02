---
titel: Hallenschlüssel und Gutscheine verwalten
teil: 4
reihenfolge: 160
apps: /tco/hallenschluessel, /tco/gutscheine
fuer: Hallenwart, Kassenwart
stand: 2027-01-02
---
Hier verwaltest du, wer einen **Hallenschlüssel** hat – jede Ausgabe und Rückgabe mit Pfand, Quittung und Beleg –, und stellst **Gutscheine** und **Zehnerkarten** aus, die auf der Hallenrechnung verrechnet werden.

Du findest beide Apps im Menü unter **Tennishalle**.

![Hallenschlüssel: ausgegebene Schlüssel mit Pfand, Quittung und Beleg (Beispiel mit erfundenen Namen)](bilder/hallenschluessel.png)

## Hallenschlüssel: die Seite auf einen Blick

Oben: **Ausgegeben / offen** oder **Alle Vorgänge**; **Schlüssel ausgeben**; für Administratoren **FI-Abgleich**, historische Ausgaben buchen und ggf. **Altdaten einfügen**.

| Spalte | Inhalt |
| --- | --- |
| **Vorgang** | Nummer |
| **Art** | Ausgabe oder Rückgabe |
| **Person**, **Datum** | – |
| **Ausgegeben / empfangen von** | wer für den Verein gehandelt hat |
| **Pfand** | Betrag |
| **Quittung** | wartet, quittiert, Quittung überfällig |
| **Quittiert durch** | Person und Weg |
| **Rechnung / Buchung** | Hallenrechnung bzw. FI-Beleg des Pfands |
| **Beleg** | Paperless-Dokument |
| **Stand** | Schlüssel ausgegeben, zurückgegeben, storniert, früherer Vorgang |
| (Knopf) | **Rückgabe** |

Spalten mit Auswahlfeld im Kopf lassen sich filtern. Ein Klick auf eine Zeile öffnet den Vorgang.

### Schlüssel ausgeben

![Dialog Hallenschlüssel ausgeben](bilder/hallenschluessel-ausgeben.png)

1. **Schlüssel ausgeben**: Person wählen, optional Schlüsselnummer und Bemerkung.
2. **Ausgabe erfassen**. Das Pfand kommt als Position auf die nächste Hallenrechnung der Person.
3. Die Person quittiert den Erhalt über einen Link, auch ohne Portalzugang.

### Ein Vorgang

Zeigt alle Angaben und das Protokoll. Knöpfe: **Beleg** (PDF), **Quittungslink erneut senden**, bei Rückgaben die Empfangsbestätigung des Vereins, **Rückgabe erfassen**, **An Rückgabe erinnern**, **Inhaber ändern**, **Beleg in Paperless ablegen** und **Stornieren** (mit Grund, mindestens drei Zeichen).

**Inhaber ändern** nimmst du, wenn der Schlüssel auf eine andere Person übergeht, z. B. in der Familie: **Neuer Inhaber** wählen (Mitglied oder Kunde) und **Grund** angeben. Der Vorgang bleibt mit Datum, Pfand, Rechnung bzw. Buchung und Beleg bestehen, nur der Inhaber wechselt; der Wechsel steht im Protokoll. Wer schon einen Schlüssel hat, kann keinen zweiten übernehmen.

### An die Rückgabe erinnern

Mit **An Rückgabe erinnern** fragst du per E-Mail nach, ob die Person den Schlüssel noch braucht oder zurückgeben möchte. Der Knopf steht im Vorgang, solange der Schlüssel ausgegeben ist. Ohne hinterlegte E-Mail-Adresse ist er gesperrt.

1. **Vorlage** wählen: **Ausgetretenes Mitglied**, **Hallennutzer** oder **Inaktives Mitglied**. Die passende ist schon gewählt.
2. **Betreff** und **Text** bei Bedarf anpassen. Wechselst du danach die Vorlage, fragt das Portal nach, bevor deine Änderungen verloren gehen.
3. **Senden**. Die Erinnerung steht danach im Protokoll, Antworten gehen an dich.

Das Pfand steht nur im Text, wenn es wirklich hinterlegt ist, also gebucht oder mit der Hallenrechnung bezahlt. Darüber siehst du die letzte Hallenbuchung und wann zuletzt erinnert wurde. Die drei Standardtexte änderst du unter **Einstellungen → E-Mail-Texte**.

### Rückgabe

**Rückgabe** bzw. **Rückgabe erfassen**: Datum, Zustand, Bemerkung; **Rückgabe erfassen**. Das Pfand wird auf der Hallenrechnung gutgeschrieben, und der Verein bestätigt den Empfang.

### Für Administratoren

- **FI-Abgleich**: Pfandbuchungen in den FI-Belegen mit Vorgängen verknüpfen; aus einer offenen Buchung einen Altfall-Vorgang anlegen.
- **Altfälle buchen** (historische Ausgaben): alten Ausgaben ohne Rechnung Ausgeber und Wert geben und FI-Buchungen erzeugen.
- **Altdaten einfügen**: Liste aus Excel einfügen, **Vorschau**, übernehmen und danach je Vorgang das alte Dokument in Paperless ablegen.

## Gutscheine und Zehnerkarten

Oben: **Gutschein**, **Zehnerkarte**, **Einstellungen** (Erlöskonto der Wertgutscheine, Einlösen an der Theke); Suche nach Nummer, Inhaber, Käufer, für, von, dazu die Filter **Status** und **Noch offen**. Kennzahlen zeigen das offene Guthaben und die offenen Stunden – das, was der Verein noch einlösen muss – und was **bereits gespielt** ist.

![Gutscheine: je Zeile Status, Balken mit dem gespielten Anteil und die Schritte versendet und gezahlt (Testdaten)](bilder/gutscheine-fortschritt.png)

![Dialog „Gutschein ausstellen“: Wert, Verkaufspreis, für und von, Widmung, Gültigkeit, Erlöskonto, Zahlung und Person](bilder/gutschein-ausstellen.png)

| Spalte | Inhalt |
| --- | --- |
| **Nummer** | Nummer, Art und Tag der Ausstellung |
| **Fortschritt** | Status, Balken mit dem gespielten Anteil und Haken für **versendet** und **gezahlt** |
| **Für / Inhaber** | Beschenkter bzw. zugeordnete Person |
| **Käufer** | wer online gekauft oder bestellt hat, mit Zahlweg; bei von der Verwaltung ausgestellten die Angabe **Von** vom Gutschein, sonst wer ausgestellt hat |
| **Wert**, **Rest** | Wert bzw. Stunden und was noch übrig ist |
| **Preis** | Verkaufspreis (0 = verschenkt), darunter das Zahldatum |
| **Gültig bis** | – |

### Fortschritt und Status

Jeder Gutschein hat genau einen Status: den am weitesten erreichten Schritt.

| Status | Bedeutung |
| --- | --- |
| **Bestellt** | im Portal bestellt, die Überweisung fehlt noch |
| **Ausgestellt** | angelegt, weder versendet noch bezahlt |
| **Versendet** | versendet oder übergeben, noch nicht bezahlt |
| **Gezahlt** | bezahlt, noch nichts gespielt |
| **x % gespielt** | ein Teil ist verrechnet, auch auf Rechnungen in Bearbeitung und an der Theke |
| **Abgeschlossen** | aufgebraucht und bezahlt |
| **Abgelaufen** | „Gültig bis“ ist vorbei und es ist noch etwas übrig |
| **Storniert** | gilt nicht mehr |

Die Haken darunter zeigen **versendet** und **gezahlt** unabhängig vom Status. So siehst du auch einen Gutschein, der schon gespielt, aber noch nicht bezahlt ist. Fährst du mit der Maus darüber, steht dort der Tag.

### Ausstellen

1. **Gutschein** oder **Zehnerkarte**.
2. **Wert (€)** (nur Gutschein), **Verkaufspreis (€, 0 = verschenkt)**, **Für (steht auf dem Gutschein)**, **Von**, **Widmung (optional)**, **Gültig bis**, **Erlöskonto** und **Zahlung** (**noch offen** oder heute bar, Überweisung, Rechnung).
3. **Ausstellen**. Das Portal vergibt Nummer und Einlösecode und zeigt den Gutschein als PDF zum Drucken.

### Ein Gutschein im Detail

Ein Klick öffnet ihn: PDF, Versand vermerken (**Heute versendet** bzw. zurücknehmen), Zahlung vermerken (**Heute bar bezahlt** bzw. zurücknehmen), Person zuordnen (dann muss sie nichts einlösen) und **Verbrauch je Rechnung**. **Stornieren** braucht einen Grund.

Wer Gutscheine ausstellen darf, sieht hier auch immer die Zeile **Einlösecode**:

- **Bestellt, noch nicht bezahlt:** „nach Zahlungseingang“. Den Code zeigt das Portal erst, wenn die Zahlung im FI-Beleg zugeordnet ist.
- **Gültig:** der Code. Er ist wie Bargeld, gib ihn nur dem Inhaber weiter.
- **Eingelöst:** der Code mit dem Zusatz „(eingelöst)“.
- **Storniert:** „gilt nicht mehr“.

```ablauf
Hallenwart: Gutschein ausstellen
Beschenkter: Code einlösen
Portal: Auf Hallenrechnung verrechnen
```

### Vom Kauf bis zum FI-Beleg: der zeitliche Ablauf

Lies das Bild von oben nach unten. Orange sind die Jobs, die im Hintergrund laufen, schwarz die Buchungen in den [FI-Belegen](kapitel:tco-fi-belege).

![Zeitlicher Ablauf Gutschein: Bestellung, Überweisung, Kontoabruf um 06:30, Buchung 1200 an 8003, Gutschein gültig, E-Mail mit Code, Einlösung auf der Hallenrechnung](bilder/gutschein-zeitablauf.png)

- **E-Mails:** Beide gehen nur von selbst hinaus, wenn sie unter **Online-Zahlung → 4. Gutscheine** eingeschaltet sind. Die erste kannst du auch von Hand senden.
- **Ohne Bankzugang:** Du liest den Kontoauszug im Bankimport ein. Das Portal prüft die sicheren Treffer dann sofort, die Uhrzeiten 06:30 und 06:50 spielen keine Rolle.
- **Zahlung buchen:** Der Job **Sichere Zahlungseingänge buchen** bucht nur, wenn die Automatik in den FI-Belegen auf **An** steht. Im Probelauf buchst du die Zahlung im Bankimport.
- **Online gekauft:** Der Gutschein gilt sofort nach der Zahlung. Das Geld läuft dann wie bei der Vorkasse über SumUp.

### So wird ein Gutschein gebucht (T-Konten)

Ein Gutschein ist mit dem Verkauf Erlös auf **8003 Hallenmiete**. Beim Einlösen entsteht kein zweiter Erlös, gebucht wird nur, was noch bezahlt wird.

![Buchungsbeispiel Gutschein in T-Konten: Verkauf auf 8003, beim Einlösen wird nur die Restzahlung gebucht, die Rechnung über 0 € ohne Buchung (erfundene Beträge)](bilder/gutschein-t-konten.png)

| Vorgang | Soll | Haben | Wer bucht |
| --- | --- | --- | --- |
| Verkauf per Überweisung | 1200 Bank | 8003 Hallenmiete | Bankimport |
| Verkauf bar | 1000 Kasse | 8003 Hallenmiete | Kassenwart; **Heute bar bezahlt** ist nur ein Vermerk |
| Verkauf online über SumUp (wenn eingeschaltet) | 1360 Geldtransit | 8003 Hallenmiete | Portal; ausgezahlt wird wie bei der Vorkasse |
| Stunden genutzt, Rest wird bezahlt | 1200 Bank (nur der Rest) | 8003 Hallenmiete | Bankimport mit der Restzahlung |
| Stunden genutzt, Rechnung 0 € | keine Buchung | keine Buchung | – |
| Erstattung an den Käufer | ursprüngliches Konto des Gutscheins (8003) | 1200 Bank | Kassenwart; den Gutschein stornieren |
| Gutschein verfällt mit Rest | keine Buchung | keine Buchung | – |

- **Konto festlegen:** 8003 ist eingetragen. Ändern kannst du es unter **Einstellungen → Kontenfindung**, Zeile **Gutscheine: Verkauf und Einlösung**. Die Zehnerkarte hat ihr Konto am Produkt.
- **Schon ausgestellte Gutscheine** behalten das Konto, das bei der Ausstellung galt. Liegt es auf einem anderen Erlöskonto (z. B. 8009), bucht die Einlösung mit Restzahlung den eingelösten Betrag von dort auf 8003 um. Eine Erstattung geht ebenfalls dorthin.
- **Offenes Guthaben:** 8003 zeigt nicht, wie viel noch eingelöst wird. Das steht oben in der App **Gutscheine**.
- **An der Theke eingelöst:** Das Portal bucht nichts um, der Erlös bleibt auf 8003.

Wie eine Vorkasse gebucht wird, steht unter [Onlinezahlungen](kapitel:tco-zahlungen).

## Funktionen im Einzelnen: Hallenschlüssel

Jede Funktion mit Weg, Berechtigung und Folge. **Wer darf** nennt die übliche Rolle; maßgeblich sind die Rechte, die der Vorstand unter **Administration → Rollen** vergibt. Ansehen braucht *Hallenschlüssel: … ansehen*, Ausgeben und Zurücknehmen *Hallenschlüssel ausgeben und zurücknehmen …*, die Verwaltungsknöpfe *Hallenschlüssel verwalten …*. Jeder Schritt steht im Protokoll des Vorgangs.

![Dialog „Abgleich mit Kontobewegungen“: FI-Buchungen der Konten den Schlüsselvorgängen gegenübergestellt (Beispiel mit erfundenen Namen, Beträge verfremdet)](bilder/schluessel-fi-abgleich.png)

### Schlüssel ausgeben
- **So geht es:** **Schlüssel ausgeben** → Person (**Andere Person** wechselt), Schlüsselnummer, Bemerkung → **Ausgabe erfassen**.
- **Wer darf:** Hallenwart mit dem Recht zum Ausgeben.
- **Danach:** Das Pfand kommt als Position auf die nächste Hallenrechnung der Person. Sie bekommt per E-Mail einen Quittungslink; solange sie nicht quittiert, steht die Quittung im Arbeitsvorrat und wird nach der Frist „überfällig“.

### Inhaber ändern
- **So geht es:** Vorgang des ausgegebenen Schlüssels öffnen → **Inhaber ändern** → **Neuer Inhaber** wählen, **Grund** angeben → **Inhaber ändern**.
- **Wer darf:** wie Ausgeben.
- **Danach:** Der Schlüssel steht beim neuen Inhaber, der bisherige hat keinen mehr. Pfand, Rechnung und Beleg bleiben unverändert; die Rückgabe läuft später über den neuen Inhaber.

### Rückgabe erfassen
- **So geht es:** in der Liste **Rückgabe** oder im Vorgang **Rückgabe erfassen** → Datum, Zustand, Bemerkung → **Rückgabe erfassen**.
- **Wer darf:** wie Ausgeben.
- **Danach:** Das Pfand wird auf der Hallenrechnung gutgeschrieben. Die Person bekommt einen Link, mit dem sie die Rückgabe bestätigt.

### Empfang bestätigen
- **So geht es:** Rückgabe-Vorgang mit Status „wartet“ → **Empfang bestätigen**.
- **Wer darf:** wie Ausgeben.
- **Danach:** Der Verein hat den Empfang quittiert; der Vorgang ist abgeschlossen.

### Quittungslink erneut senden
- **So geht es:** Vorgang → **Quittungslink erneut senden**.
- **Wer darf:** wie Ausgeben.
- **Danach:** Die Person bekommt die E-Mail mit dem Link noch einmal.

### Beleg ansehen / in Paperless ablegen
- **So geht es:** Vorgang → **Beleg** (PDF) bzw. **Beleg in Paperless ablegen**.
- **Wer darf:** Beleg ansehen alle mit Leserecht, Ablegen wie Ausgeben.
- **Danach:** Der Beleg liegt in Paperless und steht in der Spalte **Beleg**.

### Vorgang stornieren
- **So geht es:** Vorgang → **Stornieren** → Grund (mindestens drei Zeichen) → bestätigen.
- **Wer darf:** wie Ausgeben; nur der letzte Vorgang der Person.
- **Danach:** Die Pfandposition wird aus der Hallenrechnung entfernt. Ist die Rechnung schon versendet, nennt ein Hinweis die nötige Gegenposition; eine FI-Buchung bleibt bestehen und muss bei Bedarf in den FI-Belegen storniert werden.

### FI-Abgleich
- **So geht es:** **FI-Abgleich** → Kassenkonten wählen → Buchung mit Vorgang verknüpfen, **Verknüpfung lösen** oder aus einer offenen Buchung einen Altfall-Vorgang anlegen.
- **Wer darf:** mit dem Recht *Hallenschlüssel verwalten*.
- **Danach:** Pfandbuchungen in den FI-Belegen sind den Vorgängen zugeordnet.

### Historische Ausgaben buchen
- **So geht es:** **Altfälle buchen** → Ausgeber und Wert je Vorgang → **Sichern**.
- **Wer darf:** wie FI-Abgleich.
- **Danach:** Für alte Ausgaben ohne Rechnung entstehen FI-Buchungen auf dem Kassenkonto.

### Altdaten einfügen
- **So geht es:** **Altdaten einfügen** → Liste aus Excel einfügen → **Vorschau** → Zeilen anhaken → übernehmen → Dokumente ablegen → **Fertig**.
- **Wer darf:** wie FI-Abgleich; nur, solange die Funktion eingeschaltet ist.
- **Danach:** Die Altfälle sind als Vorgänge angelegt, mit Buchung auf das Kassenkonto.

### Einstellungen
- **So geht es:** Zahnrad.
- **Wer darf:** wie FI-Abgleich.
- **Danach:** öffnet die Einstellungen der Tennishalle (Pfand, Fristen, Kassenkonto, Spielregeln).

## Funktionen im Einzelnen: Gutscheine und Zehnerkarten

Ansehen braucht *Gutscheine und Zehnerkarten ansehen*, alles andere *Gutscheine und Zehnerkarten ausstellen …*.

![Dialog „Erlöskonto für Gutscheine“: Konto aus dem Kontenstamm für Verkauf und Einlösung](bilder/gutschein-erloeskonto.png)

### Gutschein / Zehnerkarte ausstellen
- **So geht es:** **Gutschein** oder **Zehnerkarte** → Angaben → **Ausstellen**.
- **Wer darf:** Hallenwart oder Kassenwart mit dem Pflegerecht.
- **Danach:** Nummer und Einlösecode werden vergeben, das PDF öffnet sich zum Drucken. Mit Person zugeordnet wird das Guthaben gleich auf ihre offenen Hallenrechnungen verrechnet.

### Gutschein als PDF
- **So geht es:** Symbol **Gutschein als PDF** in der Liste oder im Gutschein.
- **Wer darf:** wie Ausstellen.
- **Danach:** zeigt den Gutschein zum Drucken, ändert nichts.

### Person zuordnen
- **So geht es:** Gutschein öffnen → **Person suchen** → Person wählen.
- **Wer darf:** wie Ausstellen.
- **Danach:** Die Person muss den Code nicht einlösen; das Guthaben wird auf ihre Hallenrechnungen verrechnet. Wechseln geht nicht mehr, sobald etwas auf gedruckten oder versendeten Rechnungen verrechnet ist.

### Nach Status filtern
- **So geht es:** oben bei **Status** einen oder mehrere Status anhaken; die Zahl dahinter sagt, wie viele Gutscheine ihn haben. **Noch offen** zeigt nur, wo die **Zahlung fehlt** oder was **nicht versendet** ist. Am Rechner lässt sich auch jede Spalte über ihren Kopf filtern und sortieren.
- **Wer darf:** alle, die Gutscheine ansehen dürfen.
- **Danach:** ändert nur die Anzeige. Mit dem Symbol **Variante sichern** merkst du dir die Auswahl.

### Zahlungsdaten per E-Mail senden
- **So geht es:** eine unbezahlte Bestellung öffnen → **Zahlungsdaten per E-Mail senden** → **Senden**. Daneben steht, wann die E-Mail zuletzt hinausging.
- **Wer darf:** wie Ausstellen.
- **Danach:** Der Käufer bekommt IBAN, Betrag, Verwendungszweck und die Rechnung als PDF mit QR-Code. Das geht auch, wenn die automatischen E-Mails ausgeschaltet sind, und beliebig oft bis zur Zahlung. Fehlt die E-Mail-Adresse des Käufers, ist der Knopf gesperrt.

![Unbezahlte Bestellung mit dem Knopf „Zahlungsdaten per E-Mail senden“ (erfundene Angaben)](bilder/gutschein-bestellmail.png)

### Versand vermerken / zurücknehmen
- **So geht es:** Gutschein öffnen → **Heute versendet** bzw. **Versandvermerk zurücknehmen**.
- **Wer darf:** wie Ausstellen.
- **Danach:** Der Haken **versendet** ist gesetzt bzw. wieder leer. Das Portal verschickt dabei nichts. Bei im Portal gekauften Gutscheinen und bei solchen, die schon einer Person gehören, setzt das Portal den Haken selbst.

### Zahlung vermerken / zurücknehmen
- **So geht es:** Gutschein öffnen → **Heute bar bezahlt** bzw. **Zahlungsvermerk zurücknehmen**.
- **Wer darf:** wie Ausstellen.
- **Danach:** Der Verkaufspreis gilt als bezahlt bzw. wieder offen.

### Gutschein stornieren
- **So geht es:** Gutschein öffnen → **Stornieren** → Grund → **Stornieren**.
- **Wer darf:** wie Ausstellen.
- **Danach:** Der Gutschein gilt nicht mehr. Bei einer noch unbezahlten Online-Bestellung wird die Rechnung dazu ausgebucht (keine Mahnung). Sonst werden die offenen Rechnungen der Person neu verrechnet.

### Einstellungen: Erlöskonto und Theke
- **So geht es:** **Einstellungen** → Konto, Haken **Wertgutscheine auch an der Theke einlösbar** → **Sichern**.
- **Wer darf:** wie Ausstellen.
- **Danach:** Neue Wertgutscheine buchen auf dieses Konto. Die Zehnerkarte hat ihr Konto am Produkt. Mit dem Haken kann der Thekendienst Wertgutscheine beim Kassieren eines Gastbelegs mit dem Code einlösen, siehe [Theke](kapitel:tco-theke); der Rest bleibt für später. Im Gutschein steht der Verbrauch dann mit „an der Theke eingelöst“. Zehnerkarten gelten nur für Hallenstunden.

## Gut zu wissen

- Jede Person hat höchstens einen Schlüssel. Den Stand siehst du auch im Mitgliederstamm, geändert wird er nur hier.
- Bestellungen der Mitglieder (unter [Meine Gutscheine](kapitel:tco-meine-gutscheine)) stehen mit Stand „bestellt“, bis die Zahlung eingeht. Sind die E-Mails unter **Einstellungen → Finanzen → Online-Zahlung** eingeschaltet, bekommt der Käufer die Zahlungsdaten sofort und den Gutschein mit Code nach der Zahlung; der Versand ist dann schon vermerkt.
- Auf schon versendeten Rechnungen bleibt die Einlösung auch nach einem Storno bestehen.
- Den Preis der Zehnerkarte pflegst du unter [Produkte und Preise](kapitel:tco-konten-produkte).

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Ein Gutschein lässt sich nicht umhängen. | Er ist schon auf einer versendeten Rechnung verrechnet. |
| Hinweis „kein Erlöskonto“. | Über **Einstellungen** das Erlöskonto für Gutscheine festlegen. |
| Die Quittung bleibt aus. | **Quittungslink erneut senden**; nach Frist steht „Quittung überfällig“. |
