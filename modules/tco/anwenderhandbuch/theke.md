---
titel: Theke
teil: 3
reihenfolge: 30
apps: /tco/theke
fuer: Thekendienst
stand: 2026-12-15
---
Mit der App **Theke** kassierst du Gäste und schreibst Verzehr von Mitgliedern auf deren Konto an. Sie ist für das Handy oder Tablet hinter der Theke gemacht.

Du findest die App im Menü unter **Clubhaus → Theke**.

![Theke: Gast kassieren oder Mitglied anschreiben, offene Gastbelege zum Fortsetzen und die Preisliste mit Gästepreisen (Beispiel mit erfundenen Namen, Testdaten)](bilder/theke.png)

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

Die Preisliste funktioniert in beiden Modi gleich: Rubrik wählen, je Produkt **+** und **–**, darunter die gewählten Positionen mit **Summe** und **Leeren**. Für Gäste gelten die Gästepreise, wo welche hinterlegt sind („(Gästepreis)“).

## Für ein Mitglied anschreiben

![Modus Mitglied: Mitglied gewählt, zwei Pils und ein Wasser ausgewählt, darunter Auf Konto anschreiben (Testdaten)](bilder/theke-mitglied.png)

1. Wähle oben **Mitglied**.
2. Tipp unter **Mitglied** den Namen ein und wähle ihn aus.
3. Wähle die Produkte mit **+**.
4. Tippe **Auf Konto anschreiben**.

Der Betrag erscheint beim Mitglied unter **Mein Verzehr** und wird am Monatsende abgerechnet, siehe [Mein Verzehr](kapitel:tco-mein-verzehr).

## Einen Gast kassieren

![Dialog „… kassieren“ mit der Zahlart unter Bezahlt per (Testdaten)](bilder/theke-kassieren.png)

1. Wähle oben **Gast**.
2. Trag **Name des Gastes** oder **Gruppe / Verein** ein (z. B. „Gastverein Medenspiel“), dazu bei Bedarf **E-Mail (für den Beleg)** und **Mobil (WhatsApp)**.
3. Wähle die Produkte und tippe **Beleg anlegen**. Der Beleg bleibt offen.
4. Bestellt der Gast nach, tippe ihn unter **Offenen Beleg fortsetzen** an, wähle die Produkte und **Hinzufügen**. **Bisher auf dem Beleg** zeigt den Stand; **Neuer Gast** beginnt einen neuen Beleg.
5. Zum Bezahlen tippe **Kassieren**. Im Dialog **… kassieren** wählst du unter **Bezahlt per** die Zahlart (Bar, Karte, PayPal …) und bestätigst mit **Kassiert – Beleg erstellen**.
6. Danach öffnet sich der Beleg: **PDF** zeigen, per **E-Mail** an die Adresse unter **E-Mail an** senden oder per **WhatsApp** an die **Mobilnummer**.

```ablauf
Thekendienst: Gastbeleg anlegen
Thekendienst: Nachbestellung hinzufügen
Thekendienst: Kassieren
Gast: Beleg per E-Mail oder WhatsApp
```

## Offene Gastbelege

Je Beleg Gast, Belegnummer und Betrag. Das Listen-Symbol (**Positionen**) öffnet den Beleg mit allen Positionen, **Kassieren** schließt ihn ab.

![Ein offener Gastbeleg mit Positionen-Symbol und Kassieren (Testdaten)](bilder/theke-offene-belege.png)

## Heute und Heute kassiert

**Heute** zeigt jede Position mit Menge, Produkt, Person, Uhrzeit, ob Gast (mit Belegnummer) oder **Mitgliedskonto**, Status und Betrag. Offene Positionen stornierst du mit dem Papierkorb (**Stornieren**); stornierte erscheinen blass mit Grund.

![Heute mit allen Positionen des Tages, darunter Heute kassiert mit Zahlart (Testdaten)](bilder/theke-heute.png)

**Heute kassiert** listet die bezahlten Gastbelege mit Zahlart und Versand („gesendet“). Das PDF-Symbol (**Beleg**) öffnet den Beleg. So stimmt die Kasse am Abend.

## Der Beleg-Dialog

Zeigt Gast, Status, die Positionen und **Gesamt**. Knöpfe **PDF**, **E-Mail** (braucht den Mailversand über n8n) und **WhatsApp** (braucht Paperless). Wer den Verzehr verwaltet, kann hier mit **Beleg stornieren** einen ganzen Beleg zurücknehmen. **Schließen** beendet den Dialog.

![Beleg-Dialog mit Positionen, Gesamt, PDF, E-Mail, WhatsApp und Beleg stornieren (Testdaten)](bilder/theke-beleg.png)

## Funktionen im Einzelnen

Die App braucht das Recht **Thekendienst** (Administration → Rollen). **Beleg stornieren** und das Stornieren älterer Positionen braucht zusätzlich **Verzehr verwalten** (App Verzehrbuch), üblich beim Clubhauswart oder Kassenwart.

![Offenen Gastbeleg fortsetzen: Bisher auf dem Beleg, Hinzufügen, Kassieren und Neuer Gast (Testdaten)](bilder/theke-fortsetzen.png)

### + und –, Leeren
- **So geht es:** Rubrik wählen, je Produkt **+** (eins mehr) oder **–** (eins weniger); **Leeren** setzt die Auswahl zurück.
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

### Hinzufügen (Offenen Beleg fortsetzen)
- **So geht es:** Unter **Offenen Beleg fortsetzen** den Beleg antippen, Produkte wählen, **Hinzufügen**; **Neuer Gast** beginnt stattdessen einen neuen Beleg.
- **Wer darf:** Recht *Thekendienst*.
- **Danach:** Die Positionen kommen auf den offenen Beleg, die Summe steigt. Ein kassierter Beleg lässt sich nicht mehr erweitern.

### Kassieren
- **So geht es:** **Kassieren** am Beleg, unter **Bezahlt per** die Zahlart wählen, **Kassiert – Beleg erstellen**.
- **Wer darf:** Recht *Thekendienst*.
- **Danach:** Der Beleg ist mit Zahlart und heutigem Datum bezahlt („kassiert von …“), steht unter **Heute kassiert** und der Beleg-Dialog öffnet sich.

### Positionen und Beleg
- **So geht es:** Listen-Symbol **Positionen** bei einem offenen Beleg bzw. PDF-Symbol **Beleg** unter **Heute kassiert**.
- **Wer darf:** Recht *Thekendienst*.
- **Danach:** Der Beleg-Dialog zeigt die Positionen. Es ändert sich nichts.

### PDF, E-Mail und WhatsApp
- **So geht es:** Im Beleg-Dialog **PDF**, **E-Mail** (Adresse unter **E-Mail an**) oder **WhatsApp** (Mobilnummer).
- **Wer darf:** Recht *Thekendienst*.
- **Danach:** PDF zeigt den Beleg. E-Mail und WhatsApp legen den Beleg in Paperless ab und senden ihn; unter **Heute kassiert** steht dann „gesendet“. E-Mail braucht den Mailversand, WhatsApp Paperless.

### Stornieren (Position)
- **So geht es:** Unter **Heute** der Papierkorb an einer offenen Position. Es gibt keine Rückfrage.
- **Wer darf:** Recht *Thekendienst* für Positionen von heute; mit *Verzehr verwalten* auch ältere offene.
- **Danach:** Die Position erscheint blass mit Grund „Theke“, zählt nicht mehr und die Summe des Gastbelegs sinkt. Bereits kassierte oder abgerechnete Positionen lassen sich nur über den Beleg stornieren.

### Beleg stornieren
- **So geht es:** Im Beleg-Dialog **Beleg stornieren**. Achtung: Es gibt keine Rückfrage.
- **Wer darf:** Recht *Verzehr verwalten*.
- **Danach:** Der Beleg steht auf „storniert“, alle seine Positionen auch. Steht er schon in einem Lastschriftlauf, muss zuerst der Lauf storniert werden.

## Gut zu wissen

- Die App ist für das Handy oder Tablet hinter der Theke gemacht.
- Preise pflegt der Kassenwart in der Preisliste des Clubhauses, siehe [Clubhaus](kapitel:tco-clubhaus).

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Ein Mitglied ist nicht zu finden. | Ausgetretene Mitglieder stehen nicht mehr in der Liste. Kassiere als Gast. |
| Ein Artikel fehlt. | Sag dem Kassenwart Bescheid, er ergänzt die Preisliste. |
| E-Mail oder WhatsApp ist ausgegraut. | Der Versand ist nicht eingerichtet. Zeig das PDF auf dem Gerät oder drucke es. |
