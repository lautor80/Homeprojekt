---
titel: Mahnwesen
teil: 5
reihenfolge: 40
apps: /tco/mahnwesen
fuer: Kassenwart
stand: 2026-12-14
---
Das Mahnwesen erinnert an offene Hallenrechnungen und Verzehrabrechnungen: erst mit einer freundlichen Zahlungserinnerung, dann mit Mahnungen. Je Schuldner geht eine E-Mail mit allen fälligen Posten hinaus; wer keine E-Mail hat, bekommt einen Brief oder Anruf.

Du findest die App im Menü unter **Finanzen → Mahnwesen**.

![Mahnwesen: offene Posten mit Mahnstufe und nächstem Schritt (Beispiel mit erfundenen Namen)](bilder/mahnwesen.png)

## Die Seite auf einen Blick

Die App hat fünf Reiter:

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

## Läufe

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

1. Erinnere per Brief oder Anruf.
2. Klicke **Zustellung vermerken**, wähle den Weg (**Brief**, **Anruf**, **persönlich**), ggf. eine **Bemerkung**, und **Als zugestellt vermerken**.

**Erneut versuchen** sendet die E-Mail noch einmal, z. B. nach einer Korrektur der Adresse. Ändert sich die Adresse im Stamm, versucht es der nächste Lauf von selbst.

## Mahnsperren

Eine Mahnsperre nimmt etwas aus dem Mahnwesen heraus, etwa bei einer Ratenzahlung oder einer strittigen Rechnung.

1. Klicke **Mahnsperre setzen** (oder bei einem Posten **Mahnsperre**).
2. Wähle, ob sie für **eine Rechnung bzw. Abrechnung** oder für **alle Posten eines Mitglieds bzw. Kunden** gilt, dann Art und Person.
3. Gib einen **Grund** ein und optional ein Datum, bis wann sie gilt (leer = auf Widerruf).
4. Klicke **Sperre setzen**.

Die Tabelle zeigt **Gilt für**, **Grund**, **Bis**, **Gesetzt** (Datum und Benutzer) und **Stand**. **Aufheben** beendet eine Sperre.

## Einstellungen

Unter **Administration → Einstellungen → TC Oberthal → Finanzen → Mahnwesen**:

- **Automatischer Lauf im Hintergrund**: an/aus, Modus **nur Vorschlag – Kassenwart gibt frei** oder **automatisch senden**, Wochentage und **Uhrzeit**.
- **Fälligkeit und Posten**: welche Posten gemahnt werden (Hallenrechnungen, auch nur gedruckte; Verzehrabrechnungen zur Überweisung), Mindestbetrag, Obergrenze je Lauf.
- **Stufen**: Name, Tage bis zur nächsten Stufe, **Mahngebühr (€)** und **Buchungssperre** je Stufe; **Stufe hinzufügen**.
- **E-Mail**: **Absender-Name**, Texte und ob die Rechnung als PDF mit GiroCode beiliegt.

## Gut zu wissen

- Nach der Einrichtung ist die Automatik **aus**. Es geht nichts hinaus, bis jemand sie bewusst einschaltet.
- Die höchste Stufe aller Posten eines Schuldners bestimmt den Text der E-Mail.
- Unter dem Mindestbetrag je Schuldner wird nicht gemahnt.
- Ab einer Stufe mit Buchungssperre kann der Schuldner bis zur Zahlung keine neuen Hallenstunden buchen, auch nicht über einen abweichenden Zahler.
- Die Mahnstufe erscheint auch in der [Hallenabrechnung](kapitel:tco-hallenabrechnung) bei der Rechnung.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Es kommt kein Vorschlag. | Im Reiter **Nächster Lauf** steht, ob die Automatik an ist. Sonst von Hand **Vorschlag erzeugen**. |
| **Jetzt senden** ist grau. | Es gibt nichts zu mahnen, ein Lauf läuft gerade oder der E-Mail-Versand ist nicht eingerichtet. |
| Jemand wurde trotz Zahlung gemahnt. | Die Zahlung war noch nicht zugeordnet. Ordne sie in den [FI-Belegen](kapitel:tco-fi-belege) der Rechnung zu; der nächste Lauf berücksichtigt das. |
| Eine Stufe zählt nicht. | Bei nicht erreichbaren Schuldnern erst **Zustellung vermerken**. |
