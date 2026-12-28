---
titel: Mahnwesen
teil: 5
reihenfolge: 40
apps: /tco/mahnwesen
fuer: Kassenwart
stand: 2026-12-28
---
Das Mahnwesen erinnert an offene Hallenrechnungen und Verzehrabrechnungen: erst mit einer freundlichen Zahlungserinnerung, dann mit Mahnungen. Je Schuldner geht eine E-Mail mit allen fälligen Posten hinaus; wer keine E-Mail hat, bekommt einen Brief oder Anruf.

Du findest die App im Menü unter **Finanzen → Mahnwesen**.

![Mahnwesen: offene Posten mit Mahnstufe und nächstem Schritt (Beispiel mit erfundenen Namen)](bilder/mahnwesen.png)

## Die Seite auf einen Blick

Die App hat fünf Reiter:

![Kopf des Mahnwesens: Kennzahlen zu offenen und fälligen Posten und die Reiter (Beträge verfremdet)](bilder/mahnwesen-kopf.png)

| Reiter | Inhalt |
| --- | --- |
| **Offene Posten** | alle offenen Rechnungen mit Mahnstufe und nächstem Schritt |
| **Nächster Lauf** | Vorschau, was der nächste Lauf senden würde, und ein offener Vorschlag zur Freigabe |
| **Läufe** | alle bisherigen Mahnläufe |
| **Nicht erreichbar** | Schuldner, die per E-Mail nicht erreicht wurden |
| **Mahnsperren** | Posten und Personen, die nicht gemahnt werden |

Mit dem Zahnrad oben rechts (nur Administratoren) springst du zu den Einstellungen des Mahnwesens. Ist der E-Mail-Versand nicht eingerichtet, steht oben ein Hinweis.

## Offene Posten

Wähle unter **Anzeigen**: **fällige Posten** (Zahlungsziel überschritten), **bereits gemahnte Posten** oder **alle offenen Posten**. Das Symbol mit den Pfeilen lädt neu.

![Reiter Offene Posten: fällige Rechnungen mit Schuldner, Mahnstufe und nächstem Schritt (Beispiel mit erfundenen Namen, Beträge verfremdet)](bilder/mahnwesen-offene-posten.png)

| Spalte | Inhalt | Was du anklicken kannst |
| --- | --- | --- |
| **Art** | Hallenrechnung oder Verzehrabrechnung | – |
| **Nummer** | Rechnungs- bzw. Abrechnungsnummer | – |
| **Schuldner** | wer zahlen muss | – |
| **Fällig** | Ende des Zahlungsziels | – |
| **Offen** | offener Betrag; der Mauszeiger zeigt den Gesamtbetrag bei Teilzahlung | – |
| **Mahnstufe** | zuletzt zugestellte Stufe; Schloss = Buchungssperre (keine neuen Hallenstunden bis zur Zahlung) | – |
| **Nächster Schritt** | was der nächste Lauf tun würde, mit Hinweis | – |
| (Knöpfe) | Uhr: **Mahnhistorie** · **Mahnsperre** bzw. **Sperre aufheben** | siehe unten |

Die **Mahnhistorie** zeigt je Stufe **Wann**, **Stufe**, **Ergebnis**, **Offen**, **Frist** und den **Lauf**.

## Einen Mahnlauf machen

![Reiter Nächster Lauf mit Vorschau](bilder/mahnwesen-naechster-lauf.png)

```ablauf
Portal: Fällige Posten finden
Kassenwart: Vorschlag prüfen
Kassenwart: Freigeben und senden
Portal: E-Mails senden und ablegen
Kassenwart: Nicht Erreichbare per Brief oder Anruf
```

1. Öffne **Nächster Lauf**. Oben steht, ob die Automatik eingeschaltet ist und wann sie zuletzt lief.
2. **Vorschau: Das würde der nächste Lauf tun** zeigt je Schuldner **Stufe (Text der E-Mail)**, die **Posten**, **Offen** und **Gebühr**. Darunter stehen die neue Zahlungsfrist, die Obergrenze an E-Mails je Lauf und der Mindestbetrag.
3. Klicke auf **Vorschlag erzeugen**. Der Lauf hält die Posten fest, sendet aber nichts. Oder klicke auf **Jetzt senden**, um ohne Vorschlag sofort zu senden.
4. Im **Vorschlag aus Lauf …** (Status „wartet auf Freigabe“) prüfst du jede Zeile: **Schuldner**, **Posten**, **Stufe**, **Offen** (durchgestrichen, wenn inzwischen bezahlt), **Gebühr**, **Neue Frist** und **Ergebnis** („geändert“ oder „entfällt“, wenn sich seit dem Vorschlag etwas getan hat). Mit **Nicht mahnen** nimmst du eine Zeile heraus.
5. Klicke auf **Freigeben und senden** und bestätige. Inzwischen bezahlte oder gesperrte Posten entfallen von selbst. Mit **Verwerfen** löschst du den Vorschlag.

Ein neuer Lauf ersetzt einen noch offenen Vorschlag.

## Bitte zum Jahresabschluss

Vor dem Jahreswechsel kannst du alle Personen mit offenen Rechnungen freundlich bitten, noch bis zum 31.12. zu bezahlen. Das ist keine Mahnung: Mahnstufen, Gebühren und Buchungssperren ändern sich nicht. Gesendet wird nur, wenn du es auslöst.

![Dialog „Bitte zum Jahresabschluss“: Personen mit offenen Rechnungen, eine ohne E-Mail-Adresse und eine mit Mahnsperre (Testdaten)](bilder/mahnwesen-jahresabschluss.png)

1. Klicke im Reiter **Offene Posten** auf **Bitte zum Jahresabschluss**.
2. Prüfe die Liste. Ausgewählt sind alle Personen mit E-Mail-Adresse, die noch keine solche Bitte bekommen haben. Auch noch nicht fällige Rechnungen und kleine Beträge sind dabei.
3. Klicke auf **Weiter zu Text und Vorschau**. Ändere bei Bedarf **Bitte bezahlen bis**, **Betreff** und **Nachricht**. Unter **Vorschau für** siehst du die E-Mail jeder Person.
4. Klicke auf **Jetzt an … Personen senden**. Danach siehst du je Person das Ergebnis.

![Text und Vorschau der E-Mail mit offener Rechnung, Link, Frist und Bankverbindung (Testdaten)](bilder/mahnwesen-jahresabschluss-vorschau.png)

Jede Person bekommt eine E-Mail mit allen ihren offenen Rechnungen. Unter jeder Rechnung steht der Link, den es dafür schon gibt, zum Beispiel aus dem Rechnungsversand. Er öffnet die Rechnung ohne Anmeldung. Fehlt der Link oder läuft er vor dem Datum *Bitte bezahlen bis* ab, erzeugt das Portal beim Senden einen neuen, der 30 Tage gilt. In der Vorschau siehst du, welcher Fall zutrifft. Liegt eine Rechnung nicht in Paperless, hängt sie als PDF an. Wer einen Portalzugang hat, bekommt bei Hallenrechnungen auch den Link zum Online-Bezahlen, wenn die Online-Zahlung eingeschaltet ist.

> Nicht dabei sind Rechnungen mit Lastschrift, Posten mit Mahnsperre und Hallenrechnungen, die noch nicht versendet sind. Auf die nicht versendeten weist der Dialog hin.

## Läufe

![Reiter Läufe](bilder/mahnwesen-laeufe.png)

| Spalte | Inhalt |
| --- | --- |
| **Lauf** | Nummer |
| **Gestartet** | Zeitpunkt und von wem (oder „automatisch“) |
| **Modus** | senden, nur Vorschlag oder „Vorschlag, freigegeben von …“ |
| **Status** | Stand des Laufs; der Mauszeiger zeigt Meldungen |
| **Schuldner**, **gesendet**, **nicht erreichbar**, **Fehler** | Zählungen |
| **Betrag** | Summe der gemahnten Posten |

**Posten** öffnet die einzelnen Zeilen des Laufs.

## Nicht erreichbar

Schuldner ohne E-Mail-Adresse oder mit abgelehntem Versand: Die Stufe gilt erst als zugestellt, wenn du sie vermerkst. Die Tabelle zeigt **Schuldner**, **Posten**, **Stufe**, **Offen**, **Grund** und **Anschrift / Telefon**.

![Reiter Nicht erreichbar: Schuldner ohne E-Mail mit Anschrift und Telefon, hier leer](bilder/mahnwesen-nicht-erreichbar.png)

1. Erinnere per Brief oder Anruf.
2. Klicke **Zustellung vermerken**, wähle den Weg (**Brief**, **Anruf**, **persönlich**), ggf. eine **Bemerkung**, und **Als zugestellt vermerken**.

**Erneut versuchen** sendet die E-Mail noch einmal, z. B. nach einer Korrektur der Adresse. Ändert sich die Adresse im Stamm, versucht es der nächste Lauf von selbst.

## Mahnsperren

Eine Mahnsperre nimmt etwas aus dem Mahnwesen heraus, etwa bei einer Ratenzahlung oder einer strittigen Rechnung.

![Dialog „Mahnsperre setzen“: für alle Posten eines Mitglieds oder einen Posten, mit Grund und Ablaufdatum](bilder/mahnwesen-sperre.png)

1. Klicke **Mahnsperre setzen** (oder bei einem Posten **Mahnsperre**).
2. Wähle, ob sie für **eine Rechnung bzw. Abrechnung** oder für **alle Posten eines Mitglieds bzw. Kunden** gilt, dann Art und Person.
3. Gib einen **Grund** ein und optional ein Datum, bis wann sie gilt (leer = auf Widerruf).
4. Klicke **Sperre setzen**.

Die Tabelle zeigt **Gilt für**, **Grund**, **Bis**, **Gesetzt** (Datum und Benutzer) und **Stand**. **Aufheben** beendet eine Sperre.

## Einstellungen

Unter **Administration → Einstellungen → TC Oberthal → Finanzen → Mahnwesen**:

![Einstellungen → Finanzen → Mahnwesen: automatischer Lauf, Fälligkeit, Mindestbetrag und was gemahnt wird](bilder/mahnwesen-einstellungen.png)

- **Automatischer Lauf im Hintergrund**: an/aus, Modus **nur Vorschlag – Kassenwart gibt frei** oder **automatisch senden**, Wochentage und **Uhrzeit**.
- **Fälligkeit und Posten**: welche Posten gemahnt werden (Hallenrechnungen, auch nur gedruckte; Verzehrabrechnungen zur Überweisung), Mindestbetrag, Obergrenze je Lauf.
- **Stufen**: Name, Tage bis zur nächsten Stufe, **Mahngebühr (€)** und **Folge für Hallenbuchungen** je Stufe: *keine*, *Vorkasse (mit Begleichen der Rechnung)* oder *Buchungssperre*; **Stufe hinzufügen**.
- **E-Mail**: **Absender-Name**, Texte und ob die Rechnung als PDF mit GiroCode beiliegt.

## Funktionen im Einzelnen

Drei Rechte steuern die App (Administration → Rollen): **Mahnwesen ansehen** (Posten, Vorschau, Läufe, Sperren; Vorschläge im Arbeitsvorrat), **Mahnlauf ausführen** (Lauf starten, Vorschläge freigeben oder verwerfen, Zustellung vermerken, Mahnsperren) und **Einstellungen des Mahnwesens pflegen**. Üblich: der Kassenwart führt aus, die Einstellungen pflegt ein Administrator.

![Dialog „Mahnhistorie“ eines Postens: jede Stufe mit Ergebnis, offenem Betrag, Frist und Lauf (Beispiel mit erfundenem Namen)](bilder/mahnwesen-historie.png)

### Mahnhistorie
- **So geht es:** Im Reiter **Offene Posten** das Uhrsymbol am Posten.
- **Wer darf:** Recht *Mahnwesen ansehen*.
- **Danach:** Du siehst alle Stufen des Postens mit Ergebnis, Frist und Lauf. Es ändert sich nichts.

### Vorschlag erzeugen
- **So geht es:** Reiter **Nächster Lauf**, **Vorschlag erzeugen** und bestätigen.
- **Wer darf:** Recht *Mahnlauf ausführen*.
- **Danach:** Der Lauf hält die fälligen Posten als Vorschlag fest („wartet auf Freigabe“), es wird nichts gesendet. Ein offener Vorschlag wird ersetzt. Der Vorschlag erscheint im Arbeitsvorrat.

### Jetzt senden
- **So geht es:** Reiter **Nächster Lauf**, **Jetzt senden** und bestätigen.
- **Wer darf:** Recht *Mahnlauf ausführen*.
- **Danach:** Die Zahlungserinnerungen und Mahnungen gehen sofort per E-Mail hinaus, je Schuldner eine mit allen Posten. Die Stufe gilt als zugestellt, ggf. greift die Buchungssperre. Ist die Funktion „Mahnungen in Paperless protokollieren“ an, steht jede Stufe als Notiz am Paperless-Dokument. Rückgängig machen lässt sich das nicht.

### Bitte zum Jahresabschluss
- **So geht es:** Reiter **Offene Posten**, **Bitte zum Jahresabschluss**, Personen wählen, **Weiter zu Text und Vorschau**, **Jetzt an … Personen senden**.
- **Wer darf:** Recht *Mahnlauf ausführen*.
- **Danach:** Je Person geht eine E-Mail hinaus. Unmittelbar vorher prüft das Portal den Zahlungsstand; inzwischen Bezahltes entfällt. Der Versand läuft weiter, auch wenn du das Fenster schließt. Das Ergebnis steht unter **Läufe** (Modus „Jahresabschluss“) und in der **Mahnhistorie**. Die Mahnstufe bleibt, wie sie war. Rückgängig machen lässt sich der Versand nicht.

### Nicht mahnen
- **So geht es:** Im **Vorschlag aus Lauf …** bei einer Zeile **Nicht mahnen**.
- **Wer darf:** Recht *Mahnlauf ausführen*.
- **Danach:** Der Posten fällt aus diesem Vorschlag heraus. Im nächsten Lauf ist er wieder dabei, wenn er dann noch fällig ist; dauerhaft hilft nur eine Mahnsperre.

### Freigeben und senden
- **So geht es:** Im Vorschlag **Freigeben und senden** und bestätigen.
- **Wer darf:** Recht *Mahnlauf ausführen*.
- **Danach:** Wie **Jetzt senden**, aber nur für die Zeilen des Vorschlags. Unmittelbar vorher prüft das Portal jeden Posten erneut; inzwischen bezahlte oder gesperrte entfallen. Der Lauf zeigt „Vorschlag, freigegeben von …“.

### Verwerfen
- **So geht es:** Im Vorschlag **Verwerfen**.
- **Wer darf:** Recht *Mahnlauf ausführen*.
- **Danach:** Der Vorschlag ist gelöscht, es geht nichts hinaus.

### Posten eines Laufs
- **So geht es:** Reiter **Läufe**, **Posten** in der Zeile.
- **Wer darf:** Recht *Mahnwesen ansehen*.
- **Danach:** Du siehst die einzelnen Zeilen des Laufs mit Ergebnis.

### Zustellung vermerken
- **So geht es:** Reiter **Nicht erreichbar**, **Zustellung vermerken**, Weg (Brief, Anruf, persönlich) und Bemerkung, **Als zugestellt vermerken**.
- **Wer darf:** Recht *Mahnlauf ausführen*.
- **Danach:** Die Stufe gilt als zugestellt, die Frist bis zur nächsten Stufe läuft, ggf. greift die Buchungssperre. Der Eintrag verschwindet aus **Nicht erreichbar** und dem Arbeitsvorrat.

### Erneut versuchen
- **So geht es:** Reiter **Nicht erreichbar**, **Erneut versuchen**.
- **Wer darf:** Recht *Mahnlauf ausführen*.
- **Danach:** Die E-Mail geht mit der aktuellen Adresse noch einmal hinaus, z. B. nach einer Korrektur im Stamm.

### Mahnsperre setzen
- **So geht es:** **Mahnsperre setzen** im Reiter **Mahnsperren** oder **Mahnsperre** am Posten; Rechnung oder ganze Person, Grund und optional **bis** angeben, **Sperre setzen**.
- **Wer darf:** Recht *Mahnlauf ausführen*.
- **Danach:** Der Posten bzw. alle Posten der Person werden nicht gemahnt, bis zum Datum oder auf Widerruf. Gibt es schon eine aktive Sperre dafür, lehnt das Portal ab.

### Sperre aufheben
- **So geht es:** **Sperre aufheben** am Posten oder **Aufheben** im Reiter **Mahnsperren**.
- **Wer darf:** Recht *Mahnlauf ausführen*.
- **Danach:** Der nächste Lauf mahnt die Posten wieder, sofern sie fällig sind.

### Einstellungen
- **So geht es:** Zahnrad oben rechts bzw. Administration → Einstellungen → TC Oberthal → Finanzen → Mahnwesen; ändern, **Stufe hinzufügen** oder die letzte Stufe entfernen, **Sichern**.
- **Wer darf:** Recht *Einstellungen des Mahnwesens pflegen*.
- **Danach:** Die Werte gelten ab dem nächsten Lauf. Mit eingeschalteter Automatik läuft der Lauf zu den Wochentagen und der Uhrzeit von selbst, je nach Modus als Vorschlag oder mit Versand.

## Gut zu wissen

- Nach der Einrichtung ist die Automatik **aus**. Es geht nichts hinaus, bis jemand sie bewusst einschaltet.
- Die höchste Stufe aller Posten eines Schuldners bestimmt den Text der E-Mail.
- Unter dem Mindestbetrag je Schuldner wird nicht gemahnt.
- Ab einer Stufe mit Buchungssperre kann der Schuldner bis zur Zahlung keine neuen Hallenstunden buchen, auch nicht über einen abweichenden Zahler.
- Ab einer Stufe mit der Folge **Vorkasse** bucht der Schuldner neue Hallenstunden nur noch mit Online-Zahlung (SumUp/PayPal). Dabei bezahlt er die angemahnten Hallenrechnungen in derselben Zahlung mit; danach bucht er wieder auf Rechnung. Er kann die angemahnte Rechnung auch einzeln unter **Meine Rechnungen** online bezahlen, selbst wenn „Hallenrechnungen online bezahlen“ ausgeschaltet ist. Nichts wird am Mitglied gespeichert: Mit der Zahlung endet die Vorkasse von selbst, eine Mahnsperre (z. B. Ratenzahlung) hebt sie auf. Das Kennzeichen **Vorkasse Hallenbuchung** am Mitglied bzw. Hallenkunden schlägt die Mahnung: *nie Vorkasse* schaltet sie ab, *immer Vorkasse* gilt auch ohne Mahnung. Eine Buchungssperre einer höheren Stufe geht vor.
- Die Mahnstufe erscheint auch in der App [Rechnungen verwalten](kapitel:tco-hallenabrechnung) bei der Rechnung.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Es kommt kein Vorschlag. | Im Reiter **Nächster Lauf** steht, ob die Automatik an ist. Sonst von Hand **Vorschlag erzeugen**. |
| **Jetzt senden** ist grau. | Es gibt nichts zu mahnen, ein Lauf läuft gerade oder der E-Mail-Versand ist nicht eingerichtet. |
| Jemand wurde trotz Zahlung gemahnt. | Die Zahlung war noch nicht zugeordnet. Ordne sie in den [FI-Belegen](kapitel:tco-fi-belege) der Rechnung zu; der nächste Lauf berücksichtigt das. |
| Eine Stufe zählt nicht. | Bei nicht erreichbaren Schuldnern erst **Zustellung vermerken**. |
