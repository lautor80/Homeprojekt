---
titel: Theke
teil: 3
reihenfolge: 30
apps: /tco/theke
fuer: Thekendienst
stand: 2026-12-18
---
Mit der App **Theke** kassierst du Gäste und schreibst Verzehr von Mitgliedern auf deren Konto an. Sie ist für das Handy oder Tablet hinter der Theke gemacht.

Du findest die App im Menü unter **Clubhaus → Theke**.

![Theke: Gast oder Mitglied, offene Gastbelege zum Fortsetzen und die Preisliste mit Reiter Häufig und Gästepreisen (Beispiel mit erfundenen Namen, Testdaten)](bilder/theke.png)

## Die Seite auf einen Blick

Oben wählst du den Modus **Gast** oder **Mitglied**. Daneben stehen die **Offenen Gastbelege** (Anzahl und Summe).

![Theke im Modus Gast: oben Gast oder Mitglied, darunter Neuer Gastbeleg, Offene Gastbelege, Heute und Heute kassiert (erfundene Namen, Testdaten)](bilder/theke-ueberblick.png)

| Abschnitt | Inhalt |
| --- | --- |
| **Neuer Gastbeleg** bzw. **Gastbeleg … erweitern** | Gast erfassen und Positionen auf seinen Beleg buchen (Modus Gast) |
| **Verzehr für ein Mitglied anschreiben** | Mitglied wählen und anschreiben (Modus Mitglied) |
| **Offene Gastbelege** | Belege, die noch nicht bezahlt sind |
| **Heute** | alle Positionen des Tages |
| **Heute kassiert** | heute bezahlte Gastbelege mit Zahlart |
| **Barkasse** | Wechselgeld, bar kassiert seit dem letzten Zählen, Soll in der Kasse und die letzten Kassenberichte; **Kasse zählen** |

Die Preisliste funktioniert in beiden Modi gleich: Rubrik wählen, ein Tipp auf das Produkt (oder **+**) zählt eins mehr, **–** eins weniger; darunter die gewählten Positionen mit **Summe** und **Leeren**. Vorne steht **Häufig** mit den Produkten, die in den letzten zwei Monaten am meisten gebucht wurden – meist findest du dort alles für den Abend. Für Gäste gelten die Gästepreise, wo welche hinterlegt sind („(Gästepreis)“).

## Für ein Mitglied anschreiben

![Modus Mitglied: Mitglied gewählt, zwei Pils und ein Wasser ausgewählt, darunter Auf Konto anschreiben (Testdaten)](bilder/theke-mitglied.png)

1. Wähle oben **Mitglied**.
2. Tipp unter **Mitglied** den Namen ein und wähle ihn aus.
3. Wähle die Produkte mit **+**.
4. Tippe **Auf Konto anschreiben**.

Der Betrag erscheint beim Mitglied unter **Mein Verzehr** und wird am Monatsende abgerechnet, siehe [Mein Verzehr](kapitel:tco-mein-verzehr).

## Schnell kassieren (Laufkundschaft)

Für den Gast, der nur schnell etwas trinkt und gleich zahlt:

1. Wähle oben **Gast**.
2. Tippe die Produkte an.
3. Tippe **Sofort kassieren**. Ohne Namen heißt der Beleg „Laufkundschaft“.
4. Wähle im Dialog die Zahlart und bestätige mit **Kassiert – Beleg erstellen**.

## Einen Gast kassieren

![Dialog „… kassieren“: Gutschein einlösen, Zahlart unter Bezahlt per, Gegeben mit Schnellknöpfen und Rückgeld (Testdaten)](bilder/theke-kassieren.png)

1. Wähle oben **Gast**.
2. Trag **Name des Gastes** oder **Gruppe / Verein** ein (z. B. „Gastverein Medenspiel“), dazu bei Bedarf **E-Mail (für den Beleg)** und **Mobil (WhatsApp)**.
3. Wähle die Produkte und tippe **Beleg anlegen**. Der Beleg bleibt offen.
4. Bestellt der Gast nach, tippe ihn unter **Offenen Beleg fortsetzen** an, wähle die Produkte und **Hinzufügen**. **Bisher auf dem Beleg** zeigt den Stand; **Neuer Gast** beginnt einen neuen Beleg.
5. Zum Bezahlen tippe **Kassieren**. Im Dialog **… kassieren** wählst du unter **Bezahlt per** die Zahlart (Bar, Karte, PayPal). Bei **Bar** tippst du unter **Gegeben** den Schein an (oder **passend**), das **Rückgeld** steht darunter. Bestätige mit **Kassiert – Beleg erstellen**.
6. Danach öffnet sich der Beleg: **PDF** zeigen, per **E-Mail** an die Adresse unter **E-Mail an** senden oder per **WhatsApp** an die **Mobilnummer**.

```ablauf
Thekendienst: Gastbeleg anlegen
Thekendienst: Nachbestellung hinzufügen
Thekendienst: Kassieren
Gast: Beleg per E-Mail oder WhatsApp
```

## Mit Karte am SumUp-Leser bezahlen

Ist ein SumUp-Kartenleser gekoppelt, geht der Betrag direkt an das Gerät – du tippst nichts am Leser ein.

![Dialog „… kassieren“ mit Karte: der Betrag geht an den Kartenleser „Theke“ (Testdaten)](bilder/theke-karte.png)

1. Im Dialog **… kassieren** unter **Bezahlt per** **Karte** wählen (bei Bedarf vorher den Gutschein einlösen – dann geht nur der Rest an den Leser).
2. **An Kartenleser senden**. Der Leser zeigt den Betrag.
3. Der Gast hält Karte oder Handy an den Leser. Sobald SumUp die Zahlung meldet, ist der Beleg kassiert und öffnet sich.
4. Klappt es nicht, bleibt der Beleg offen – nochmal versuchen oder anders kassieren. **Zahlung abbrechen** bricht am Leser ab, solange er noch auf die Karte wartet.

Schließt du den Wartedialog mit **Im Hintergrund weiter**, steht beim Beleg unter **Offene Gastbelege** „Kartenzahlung läuft“ und **Kartenzahlung prüfen**. Hat der Gast schon anders mit Karte bezahlt (Leser ausgefallen), nimm **Ohne Kartenleser vermerken**.

## Mit Gutschein bezahlen

![Dialog „… kassieren“ mit geprüftem Gutschein-Code: Guthaben, Abzug auf den Beleg und Rest für später (Testdaten)](bilder/theke-gutschein.png)

1. Tippe im Dialog **… kassieren** auf **Gutschein einlösen**.
2. Gib den **Gutschein-Code** vom Gutschein ein (drei Gruppen mit je vier Zeichen) und tippe **Prüfen**. Du siehst das Guthaben und wie viel davon auf diesen Beleg geht.
3. Reicht der Gutschein nicht, wählst du für den Rest die Zahlart wie gewohnt.
4. **Kassiert – Beleg erstellen**. Der Beleg zeigt „davon mit Gutschein bezahlt“, ein Rest bleibt auf dem Gutschein für später.

Das geht nur, wenn in den Gutschein-Einstellungen **an der Theke einlösbar** eingeschaltet ist, siehe [Hallenschlüssel und Gutscheine](kapitel:tco-schluessel-gutscheine). Zehnerkarten gelten nur für Hallenstunden.

## Kasse zählen (Kassenbericht)

Am Ende des Abends oder bei der Übergabe an den nächsten Thekendienst:

![Dialog „Kasse zählen“: Wechselgeld, bar kassiert laut Belegen, Soll, gezählt und Abgabe an den Kassenwart (Testdaten)](bilder/theke-kasse.png)

1. Tippe unter **Barkasse** auf **Kasse zählen**.
2. **Wechselgeld zu Beginn** ist vorbelegt mit dem, was nach dem letzten Zählen in der Kasse blieb. Darunter stehen die Bareinnahmen laut Belegen und das **Soll in der Kasse**.
3. Zähle das Bargeld und trag es unter **Gezählt** ein. Weicht es ab, steht die Differenz da – trag dann unter **Bemerkung** kurz den Grund ein.
4. Gibst du Geld an den Kassenwart ab, trag es unter **An den Kassenwart abgegeben** ein. Der Rest ist beim nächsten Mal das Wechselgeld.
5. **Kassenbericht sichern**.

```ablauf
Thekendienst: Gäste kassieren
Thekendienst: Kasse zählen
Kassenwart: Abgabe übernehmen
```

## Offene Gastbelege

Je Beleg Gast, Belegnummer und Betrag. Das Listen-Symbol (**Positionen**) öffnet den Beleg mit allen Positionen, **Kassieren** schließt ihn ab.

![Ein offener Gastbeleg mit Positionen-Symbol und Kassieren (Testdaten)](bilder/theke-offene-belege.png)

## Heute und Heute kassiert

**Heute** zeigt jede Position mit Menge, Produkt, Person, Uhrzeit, ob Gast (mit Belegnummer) oder **Mitgliedskonto**, Status und Betrag. Offene Positionen stornierst du mit dem Papierkorb (**Stornieren**) und bestätigst die Rückfrage; stornierte erscheinen blass mit Grund.

![Heute mit allen Positionen des Tages, darunter Heute kassiert mit Zahlart (Testdaten)](bilder/theke-heute.png)

**Heute kassiert** listet die bezahlten Gastbelege mit Zahlart und Versand („gesendet“). Das PDF-Symbol (**Beleg**) öffnet den Beleg. So stimmt die Kasse am Abend.

## Der Beleg-Dialog

Zeigt Gast, Status, die Positionen und **Gesamt**. Knöpfe **PDF**, **E-Mail** (braucht den Mailversand über n8n) und **WhatsApp** (braucht Paperless). Wer den Verzehr verwaltet, kann hier mit **Beleg stornieren** (mit Grund) einen ganzen Beleg zurücknehmen; ein eingelöster Gutschein bekommt sein Guthaben zurück. **Schließen** beendet den Dialog.

![Beleg-Dialog mit Positionen, Gesamt, PDF, E-Mail, WhatsApp und Beleg stornieren (Testdaten)](bilder/theke-beleg.png)

## Funktionen im Einzelnen

Die App braucht das Recht **Thekendienst** (Administration → Rollen). **Beleg stornieren** und das Stornieren älterer Positionen braucht zusätzlich **Verzehr verwalten** (App Verzehrbuch), üblich beim Clubhauswart oder Kassenwart.

![Offenen Gastbeleg fortsetzen: Bisher auf dem Beleg, Hinzufügen, Kassieren und Neuer Gast (Testdaten)](bilder/theke-fortsetzen.png)

### Produkt antippen, + und –, Leeren
- **So geht es:** Rubrik wählen (oder **Häufig**), Produkt antippen oder **+** (eins mehr), **–** (eins weniger); **Leeren** setzt die Auswahl zurück.
- **Wer darf:** Recht *Thekendienst*.
- **Danach:** Nur die Auswahl auf dem Gerät ändert sich; gebucht wird erst mit dem nächsten Knopf.

### Auf Konto anschreiben
- **So geht es:** Modus **Mitglied**, Mitglied suchen und wählen, Produkte wählen, **Auf Konto anschreiben**.
- **Wer darf:** Recht *Thekendienst*.
- **Danach:** Die Positionen stehen beim Mitglied unter **Mein Verzehr** mit „erfasst von“ deinem Namen und kommen in die nächste Monatsabrechnung.

### Beleg anlegen
- **So geht es:** Modus **Gast**, Name oder Gruppe (optional E-Mail und Mobil) eintragen, Produkte wählen, **Beleg anlegen**.
- **Wer darf:** Recht *Thekendienst*.
- **Danach:** Ein offener Gastbeleg mit Gästepreisen entsteht und steht unter **Offene Gastbelege**.

### Sofort kassieren
- **So geht es:** Modus **Gast**, Produkte wählen, **Sofort kassieren** (Name optional).
- **Wer darf:** Recht *Thekendienst*.
- **Danach:** Ein Gastbeleg entsteht (ohne Namen als „Laufkundschaft“) und der Dialog zum Kassieren öffnet sich sofort.

### Hinzufügen (Offenen Beleg fortsetzen)
- **So geht es:** Unter **Offenen Beleg fortsetzen** den Beleg antippen, Produkte wählen, **Hinzufügen**; **Neuer Gast** beginnt stattdessen einen neuen Beleg.
- **Wer darf:** Recht *Thekendienst*.
- **Danach:** Die Positionen kommen auf den offenen Beleg, die Summe steigt. Ein kassierter Beleg lässt sich nicht mehr erweitern.

### Kassieren
- **So geht es:** **Kassieren** am Beleg, unter **Bezahlt per** die Zahlart wählen, bei Bar unter **Gegeben** den Schein (Rückgeld wird angezeigt), **Kassiert – Beleg erstellen**.
- **Wer darf:** Recht *Thekendienst*.
- **Danach:** Der Beleg ist mit Zahlart und heutigem Datum bezahlt („kassiert von …“), steht unter **Heute kassiert** und der Beleg-Dialog öffnet sich. Bar bezahlte Belege zählen unter **Barkasse** mit.

### An Kartenleser senden
- **So geht es:** Im Dialog **… kassieren** **Karte** wählen → **An Kartenleser senden**; im Wartedialog **Zahlung abbrechen** oder **Im Hintergrund weiter**; später **Kartenzahlung prüfen** am offenen Beleg.
- **Wer darf:** Recht *Thekendienst*; nur mit gekoppeltem Kartenleser.
- **Danach:** Der Betrag (Beleg minus Gutschein) liegt am Leser. Meldet SumUp „bezahlt“, ist der Beleg mit Zahlart Karte kassiert, die SumUp-Transaktionsnummer steht im Beleg. Fehlgeschlagen oder abgebrochen: Der Beleg bleibt offen.

### Gutschein einlösen
- **So geht es:** Im Dialog **… kassieren** → **Gutschein einlösen** → Code → **Prüfen** → für einen Rest die Zahlart → **Kassiert – Beleg erstellen**.
- **Wer darf:** Recht *Thekendienst*; nur wenn Gutscheine an der Theke eingeschaltet sind.
- **Danach:** Der Gutschein wird um den Betrag des Belegs (höchstens sein Guthaben) gekürzt. Deckt er alles, steht als Zahlart „Gutschein“.

### Kasse zählen
- **So geht es:** **Barkasse** → **Kasse zählen** → Wechselgeld prüfen, **Gezählt**, ggf. Abgabe und Bemerkung → **Kassenbericht sichern**.
- **Wer darf:** Recht *Thekendienst*. Alle Kassenberichte sieht, wer das Verzehrbuch ansehen darf.
- **Danach:** Ein Kassenbericht mit Wechselgeld, Bareinnahmen, gezähltem Betrag, Abgabe und Differenz ist gesichert. Die bis dahin bar kassierten Belege zählen nicht mehr zur offenen Barkasse.

### Positionen und Beleg
- **So geht es:** Listen-Symbol **Positionen** bei einem offenen Beleg bzw. PDF-Symbol **Beleg** unter **Heute kassiert**.
- **Wer darf:** Recht *Thekendienst*.
- **Danach:** Der Beleg-Dialog zeigt die Positionen. Es ändert sich nichts.

### PDF, E-Mail und WhatsApp
- **So geht es:** Im Beleg-Dialog **PDF**, **E-Mail** (Adresse unter **E-Mail an**) oder **WhatsApp** (Mobilnummer).
- **Wer darf:** Recht *Thekendienst*.
- **Danach:** PDF zeigt den Beleg. E-Mail und WhatsApp legen den Beleg in Paperless ab und senden ihn; unter **Heute kassiert** steht dann „gesendet“. E-Mail braucht den Mailversand, WhatsApp Paperless.

### Stornieren (Position)
- **So geht es:** Unter **Heute** der Papierkorb an einer offenen Position, Rückfrage mit **Stornieren** bestätigen.
- **Wer darf:** Recht *Thekendienst* für Positionen von heute; mit *Verzehr verwalten* auch ältere offene.
- **Danach:** Die Position erscheint blass mit Grund „Theke“, zählt nicht mehr und die Summe des Gastbelegs sinkt. Bereits kassierte oder abgerechnete Positionen lassen sich nur über den Beleg stornieren.

### Beleg stornieren
- **So geht es:** Im Beleg-Dialog **Beleg stornieren**, Grund eintragen und bestätigen.
- **Wer darf:** Recht *Verzehr verwalten*.
- **Danach:** Der Beleg steht auf „storniert“, alle seine Positionen auch; ein damit eingelöster Gutschein hat sein Guthaben wieder. Steht er schon in einem Lastschriftlauf, muss zuerst der Lauf storniert werden.

## Gut zu wissen

- Die App ist für das Handy oder Tablet hinter der Theke gemacht.
- Preise pflegt der Kassenwart in der Preisliste des Clubhauses, siehe [Clubhaus](kapitel:tco-clubhaus).

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Ein Mitglied ist nicht zu finden. | Ausgetretene Mitglieder stehen nicht mehr in der Liste. Kassiere als Gast. |
| Ein Artikel fehlt. | Sag dem Kassenwart Bescheid, er ergänzt die Preisliste. |
| „Gutscheine gelten an der Theke noch nicht“. | Der Kassenwart schaltet es unter Gutscheine → **Einstellungen** ein. |
| „Es ist kein SumUp-Kartenleser gekoppelt“. | Der Kassenwart koppelt ihn im Verzehrbuch unter **Preisliste** → **Einstellungen Verzehr**, siehe [Clubhausabrechnung und Verzehrbuch](kapitel:tco-clubhaus). |
| Der Kartenleser reagiert nicht. | Leser einschalten und mit dem WLAN verbinden (er braucht Internet). Sonst am Leser von Hand kassieren und **Ohne Kartenleser vermerken**. |
| Die Kasse weicht ab. | Grund unter **Bemerkung** eintragen (z. B. „Wechselgeld falsch gezählt“); der Kassenwart sieht die Differenz im Kassenbericht. |
| E-Mail oder WhatsApp ist ausgegraut. | Der Versand ist nicht eingerichtet. Zeig das PDF auf dem Gerät oder drucke es. |
