---
titel: Jugendtraining und Trainingsplan
teil: 4
reihenfolge: 140
apps: /tco/trainingsplan, /tco/jugendtraining
fuer: Jugendwart, Kassenwart
stand: 2026-12-28
---
Hier erstellt der Jugendwart den **Trainingsplan** für das Jahr (wann trainiert wird und wann nicht) und rechnet in der **Abrechnung Jugendtraining** die Stunden der Honorartrainer ab – mit Prüfung gegen Hallenbuchungen und Trainingsplan, Zeitnachweis in Paperless und Zahlungsvermerk.

Du findest beide Apps im Menü unter **Jugend**.

![Abrechnung Jugendtraining: Kalender des Monats und erfasste Trainingszeiten (Beispiel mit erfundenen Namen, Beträge verfremdet)](bilder/jugendtraining.png)

## Trainingsplan erstellen

![Trainingsplan erstellen: Vorgaben, Sondertermine und Kalender](bilder/trainingsplan-erstellen.png)

Kopf rechts: Jahr wählen, **PDF herunterladen** bzw. **PDF drucken** (A4 quer, eine Seite), **Sichern**, **Freigeben** bzw. **Freigabe zurücknehmen** (Mitglieder sehen den Plan dann nicht mehr).

1. Wähle das Jahr. Ein neues Jahr übernimmt die Einstellungen des Vorjahres.
2. **Vorgaben**: Schulferien und Feiertage des Saarlands sind automatisch trainingsfrei. Fehlen sie, lädst du sie mit **Ferien laden** (über n8n). Lege fest, ob das Wochenende vor und nach den Ferien frei ist, und gib einen **Hinweis** (z. B. „Hallentraining ab 01.10.“) ein.
3. **Sondertermine**: **Sondertermin** hinzufügen, Datum, Bezeichnung (z. B. Weihnachtsfeier) und **kein Training** ja/nein. Termine aus dem Vereinskalender übernimmst du mit **Aus dem Vereinskalender übernehmen …**.
4. **Sichern**, dann **Freigeben**. Erst dann sehen alle Mitglieder den Plan unter [Trainingsplan ansehen](kapitel:tco-trainingsplan).

Der Kalender zeigt zwölf Monate: Ferien rot, Feiertage gelb, Sondertermine blau. Der Mauszeiger auf einem Tag nennt den Grund. Wechselst du das Jahr mit ungesicherten Änderungen, fragt das Portal nach.

## Abrechnung Jugendtraining: die Seite auf einen Blick

Oben wählst du **Monat** (Pfeile für Vor- und Folgemonat) und **Trainer**. Der Untertitel zeigt Stunden und Betrag. Fehlt für den Trainer ein gültiges Entgelt, steht ein Hinweis da. **Importieren** liest Rückmeldungen der Trainer als CSV-Datei oder aus der Nextcloud.

| Reiter | Inhalt |
| --- | --- |
| **Zeiten** | Kalender des Monats und die Trainingszeiten des Trainers |
| **Wochenraster** | eine Woche zum schnellen Eintragen |
| **Kalenderprüfung** | Abgleich mit Hallenbuchungen und Trainingsplan |
| **Abrechnung** | Trainerübersicht des Monats mit Freigabe, Zeitnachweis und Bezahlt |
| **Entgelte** | Stundensätze je Trainer und Zeitraum |
| **Trainer** | wer als Trainer abrechnet |

### Zeiten

Klicke einen Tag im Kalender an und **Neue Position**. Die Tabelle zeigt **Datum**, **Wochentag**, **Schulferien**, **Feiertag**, **Trainingsart**, **Dauer (Std.)**, **Betrag** und **€/Std.** („fehlt“ = kein Entgelt). Der Papierkorb entfernt eine Zeile.

Auf dem Handy erscheint jede Zeile als Karte: oben Wochentag und Datum (z. B. „Di, 08.12.2026“) mit dem Papierkorb rechts daneben, darunter nur die Felder mit Inhalt – Schulferien und Feiertag also nur, wenn der Tag betroffen ist. Die Trainingsart hat eine eigene, volle Zeile. Ein farbiger Rand links zeigt wie am Rechner: blau = im Kalender gewählter Tag, orange = erfasst, aber ohne Dauer.

### Wochenraster

Je Kalenderwoche eine Zeile je Trainingsart und Tag; trage die Dauer direkt ein. Ferientage sind hervorgehoben. Über **Wochentage** wählst du, welche Tage angezeigt werden.

### Kalenderprüfung

![Reiter Kalenderprüfung mit geplanten Stunden aus dem Wochenplan (Beispiel mit erfundenen Namen)](bilder/jugendtraining-kalenderpruefung.png)

Je Tag: **Abgerechnet**, **Geplant** (Stunden dieses Trainers laut Wochenplan), **Kalender** (gebuchte Stunden), **Differenz**, **Zeiten**, **Ergebnis** und **Vermerk im Kalender**.

**Womit wird verglichen?** Sind im Wochenplan der [Platzverwaltung](kapitel:tco-platzverwaltung) Trainer eingeteilt, zählen die geplanten Stunden dieses Trainers. Teilen sich zwei Trainer einen Nachmittag, wird so jeder mit seinen eigenen Stunden geprüft. Rechnet jemand Stunden ab, für die laut Plan andere eingeteilt sind, steht dort **Nicht eingeteilt – Vertretung für …?** als Hinweis. An Tagen ohne eingeteilten Trainer zählen wie bisher alle Jugendtraining-Stunden im Kalender; die Spalte **Geplant** erscheint nur, wenn es im Monat eine Einteilung gibt.

Rot heißt Klärungsbedarf, etwa Training an einem trainingsfreien Tag oder ohne Hallenbuchung; gelb ist nur ein Hinweis. Die Prüfung ändert nichts.

### Abrechnung

| Spalte | Inhalt | Was du anklicken kannst |
| --- | --- | --- |
| **Trainer**, **Stunden**, **Betrag** | Summen des Monats | QR-Code-Symbol am Betrag: Überweisen mit der Banking-App |
| **Beleg** | Belegnummer und Stand in Paperless | – |
| **Freigabe** | **Offen – Trainer kann ändern** oder **Freigegeben – gesperrt** | Auswahl |
| **Zeitnachweis** | Druck (PDF erzeugen und ablegen), abgelegtes Dokument ansehen, **WhatsApp** (letzte Fassung an den Trainer) | Knöpfe |
| **Bezahlt** | Datum und **Bezahlt** bzw. das Zahlungsdatum | Datum, Knopf |

### Mit QR-Code überweisen

![Dialog Überweisen mit QR-Code für die Banking-App, darunter Empfänger, IBAN, Betrag und Verwendungszweck (Testdaten)](bilder/jugendtraining-qr-code.png)

Einen einzelnen Trainer bezahlst du am schnellsten mit dem Handy: In der Zeile des Trainers das QR-Code-Symbol neben dem Betrag anklicken, den Code mit der Banking-App scannen und dort freigeben. Empfänger, IBAN, Betrag und Verwendungszweck sind schon ausgefüllt. Danach im selben Dialog **Als bezahlt kennzeichnen**.

Der Code erscheint nur hier im Portal, nicht auf dem Zeitnachweis. Bezahlst du mehrere Trainer auf einmal, nimm lieber den [Zahlungslauf](kapitel:tco-zahlungslauf): eine Datei, eine TAN.

### Entgelte und Trainer

- **Entgelte**: je Trainer **Gültig ab**, **Gültig bis**, **€ je Std.** und **Status**. **Neues Entgelt für** einen Trainer **gültig ab** einem Datum; der bisherige Satz endet am Vortag.
- **Trainer**: **Aktuelles Entgelt**, **Steuernummer (für den Zeitnachweis)**, **Vergütungsart (Zahlungslauf)** – Übungsleiterpauschale, Ehrenamtspauschale, Gutschrift oder Rechnung; danach warnt der [Zahlungslauf](kapitel:tco-zahlungslauf) vor der Jahresgrenze –, **Pauschale (Jahr)** (siehe unten), **Erklärung / Gutschrift** (siehe unten), **Portal-Benutzer (Meine Trainingszeiten)**; Trainer hinzufügen oder entfernen.

![Reiter Trainer mit Spalte Erklärung / Gutschrift und dem Dialog Gutschrift-Daten](bilder/jugendtraining-gutschrift.png)

### Stand der Pauschale je Trainer

Für Trainer mit Übungsleiter- oder Ehrenamtspauschale zeigt die Spalte **Pauschale 2026** (immer das laufende Jahr), wie viel vom Jahresfreibetrag schon verbraucht ist: bezahlte Zeitnachweise (Zahldatum im Jahr) plus Beträge, die in offenen [Zahlungsläufen](kapitel:tco-zahlungslauf) stehen. Der Balken ist grün, ab dem eingestellten Anteil (Standard 80 %) gelb und über der Grenze rot. Fährst du mit der Maus darüber, steht dort, was bezahlt ist, was im Zahlungslauf wartet und wie viel noch frei ist bzw. wie viel darüber liegt. Gezählt wird genauso wie bei der Warnung im Zahlungslauf.

![Reiter Trainer: Spalte Pauschale 2026 mit Balken – gelb kurz vor, rot über der Grenze (Beispiel mit erfundenen Namen und Beträgen)](bilder/jugendtraining-pauschale.png)

Nur Zahlungen über das Jugendtraining und den Zahlungslauf werden gezählt. Bekommt jemand die Pauschale zusätzlich für eine andere Tätigkeit im Verein, ist das hier nicht enthalten.

### Jahreserklärung und Gutschrift

Beides ist **freiwillig** und hängt an der Vergütungsart des Trainers:

- **Übungsleiter- oder Ehrenamtspauschale:** Einmal im Jahr erklärt der Trainer, dass er den Freibetrag (3.300 € bzw. 960 €) nicht schon woanders nutzt. Er bestätigt das selbst unter **Meine Trainingszeiten** (Text und Zeitpunkt werden gespeichert), oder der Kassenwart erfasst eine unterschriebene Papiererklärung mit **Erklärung … liegt vor**. Fehlt sie, zeigt der Zahlungslauf einen Hinweis; überweisen geht trotzdem.
- **Gutschrift:** Für freiberufliche Trainer kann der Verein statt einer Rechnung des Trainers eine Gutschrift ausstellen (§ 14 Abs. 2 Satz 2 UStG). Dafür im Dialog **Gutschrift-Daten** das Datum der vorher getroffenen **Vereinbarung**, die **Umsatzsteuer** (Kleinunternehmer, 7 % oder 19 %) und, falls vorhanden, die **USt-IdNr.** eintragen. Ab dann heißt der Monatsnachweis **Gutschrift**, trägt beide Anschriften, die Umsatzsteuer (aus dem Stundensatz herausgerechnet) bzw. den Kleinunternehmer-Hinweis und den Bezug auf die Vereinbarung. Ohne Datum bleibt es beim normalen Zeitnachweis.

```ablauf
Trainer: Stunden erfassen
Jugendwart: Kalenderprüfung
Jugendwart: Zeitnachweis freigeben
Kassenwart: überweisen im Zahlungslauf oder mit QR-Code
```

## So läuft der Monat

![Monat und Trainer wählen: der Kalender zeigt erfasste Stunden, fehlende Dauer, Schulferien und Feiertage (Beispiel mit erfundenem Namen, Beträge verfremdet)](bilder/jugendtraining-monat.png)

1. Trainer erfassen ihre Stunden unter [Meine Zeiten](kapitel:tco-meine-zeiten), oder du importierst sie.
2. Prüfe in der **Kalenderprüfung** und kläre rote Tage.
3. Setze die Freigabe auf **Freigegeben – gesperrt** und drucke den Zeitnachweis. Er wird als PDF in Paperless abgelegt; der Dateiname folgt dem Muster JJJJ_MM_TCO_ + Initialen.
4. Schicke ihn per **WhatsApp** an den Trainer.
5. Der Kassenwart überweist im [Zahlungslauf](kapitel:tco-zahlungslauf) oder mit dem **QR-Code**.
6. Nach der Zahlung kennzeichnet der Kassenwart den Monat als **Bezahlt**; das Datum steht dann auf dem Zeitnachweis (neue Fassung in Paperless).

## Funktionen im Einzelnen: Trainingsplan erstellen

Jede Funktion mit Weg, Berechtigung und Folge. **Wer darf** nennt die übliche Rolle; maßgeblich sind die Rechte, die der Vorstand unter **Administration → Rollen** vergibt. Hier gilt *Trainingsplan je Jahr erstellen …*.

![Vorgaben des Trainingsplans: Ferien laden, zusätzliche Tage ohne Training, Hinweis und Sondertermine](bilder/trainingsplan-vorgaben.png)

### Ferien laden
- **So geht es:** **Vorgaben** → **Ferien laden**.
- **Wer darf:** Jugendwart.
- **Danach:** Schulferien und Feiertage des Saarlands kommen über n8n und sind trainingsfrei. Ohne geladene Ferien lässt sich der Plan nicht freigeben.

### Sondertermin hinzufügen / entfernen
- **So geht es:** **Sondertermin** → Datum, Bezeichnung, **kein Training**; Symbol **Sondertermin entfernen**.
- **Wer darf:** Jugendwart.
- **Danach:** Nach dem Sichern zählt der Tag im Plan, in **Meine Zeiten** und in der Kalenderprüfung als Sondertermin bzw. trainingsfrei.

### Sichern / Freigeben / Freigabe zurücknehmen
- **So geht es:** **Sichern**; **Freigeben** (sichert und veröffentlicht); **Freigabe zurücknehmen**.
- **Wer darf:** Jugendwart.
- **Danach:** Freigegeben sehen alle mit *Trainingsplan ansehen* den Plan; zurückgenommen nicht mehr.

### PDF herunterladen
- **So geht es:** **PDF herunterladen** bzw. **PDF drucken**.
- **Wer darf:** Jugendwart, nach Freigabe auch Mitglieder.
- **Danach:** Plan als A4 quer, eine Seite.

## Funktionen im Einzelnen: Abrechnung Jugendtraining

Ansehen braucht *Abrechnung Jugendtraining anzeigen*, Bearbeiten *Zeiten erfassen und importieren, Zeitnachweise ablegen, als bezahlt kennzeichnen*, Entgelte und Trainer *Trainer und Trainerentgelte pflegen*.

![Reiter Abrechnung: je Trainer Stunden, Betrag, Freigabe, Zeitnachweis drucken oder per WhatsApp senden und Bezahlt (Beispiel mit erfundenen Namen, Beträge verfremdet)](bilder/jugendtraining-abrechnung.png)

### Zeit erfassen, ändern, löschen
- **So geht es:** Reiter **Zeiten** → Tag → **Neue Position** bzw. Zeile ändern oder löschen; Reiter **Wochenraster** → Dauer eintragen.
- **Wer darf:** Jugendwart mit dem Bearbeitungsrecht; nur in Monaten, die nicht freigegeben sind.
- **Danach:** Stunden und Betrag des Trainers ändern sich; der Trainer sieht die Zeiten in **Meine Zeiten**.

### Trainingstage generieren
- **So geht es:** **Zeiten** → **Wochentage** und Trainingsart → **Trainingstage generieren**.
- **Wer darf:** wie oben.
- **Danach:** Alle diese Tage des Monats stehen ohne Dauer in der Liste; trainingsfreie Tage bleiben aus.

### Importieren (CSV oder Nextcloud), Ferien synchronisieren
- **So geht es:** Import-Symbol → CSV-Datei oder **Aus Nextcloud laden**; **Ferien synchronisieren**.
- **Wer darf:** wie oben; Import nur, solange die Funktion eingeschaltet ist.
- **Danach:** Die Rückmeldungen der Trainer stehen als Zeiten im Monat; Ferien werden neu geladen.

### Kalenderprüfung
- **So geht es:** Reiter **Kalenderprüfung**; Symbol **Erneut prüfen**.
- **Wer darf:** alle mit Leserecht.
- **Danach:** nur Anzeige; rote Tage klärst du in Zeiten oder Platzbuchung. Stimmt die Vorgabe nicht, ändere die Einteilung unter **Platzverwaltung → Feste Zeiten → Wochenplan**.

### Freigabe setzen / aufheben
- **So geht es:** Reiter **Abrechnung** → **Freigabe** → **Freigegeben – gesperrt** bzw. **Offen – Trainer kann ändern**.
- **Wer darf:** wie oben.
- **Danach:** Freigegeben ist der Monat für den Trainer gesperrt und der Zeitnachweis wird in Paperless abgelegt. Offen kann der Trainer wieder ändern und neu freigeben.

### Zeitnachweis drucken, ansehen, nach Paperless übertragen
- **So geht es:** **Zeitnachweis** → Druck-Symbol → **Nach Paperless übertragen**; Büroklammer zeigt das abgelegte Dokument.
- **Wer darf:** Drucken/Ansehen mit Leserecht, Übertragen mit Bearbeitungsrecht.
- **Danach:** Ein erneuter Druck erzeugt eine neue Fassung desselben Paperless-Dokuments.

### WhatsApp an den Trainer
- **So geht es:** **Zeitnachweis** → **WhatsApp**.
- **Wer darf:** wie oben; nur mit abgelegtem Nachweis und Mobilnummer.
- **Danach:** WhatsApp öffnet sich ([App oder Browser](kapitel:tco-bedienung)) mit dem Link zur letzten Fassung; gesendet wird von deinem Gerät.

### QR-Code zum Überweisen
- **So geht es:** Reiter **Abrechnung** → QR-Code-Symbol neben dem **Betrag** → mit der Banking-App scannen und dort freigeben → **Bezahlt am** prüfen → **Als bezahlt kennzeichnen**. Die Kopier-Symbole übernehmen einzelne Angaben, zum Beispiel wenn Portal und Banking-App auf demselben Handy laufen.
- **Wer darf:** Kassenwart mit dem Bearbeitungsrecht und *Bankdaten im Klartext anzeigen*; erst nach Freigabe und Ablage in Paperless.
- **Danach:** Das Anzeigen ändert nichts. **Als bezahlt kennzeichnen** wirkt wie der Knopf **Bezahlt**. Den Betrag und den Verwendungszweck bildet das Portal wie im Zahlungslauf; bei einer Nachmeldung steht nur der offene Rest im Code.

### Bezahlt
- **So geht es:** **Bezahlt** → Datum → **Bezahlt**.
- **Wer darf:** Kassenwart mit dem Bearbeitungsrecht; erst nach Freigabe und mit Paperless.
- **Danach:** Das Zahlungsdatum steht auf einer neuen Fassung des Zeitnachweises; der Trainer kann keine Öffnung mehr anfragen.

### Entgelt anlegen / löschen
- **So geht es:** Reiter **Entgelte** → **Neues Entgelt für** Trainer, **gültig ab**, € je Std. → **Anlegen**; Löschen → bestätigen.
- **Wer darf:** mit *Trainer und Trainerentgelte pflegen*.
- **Danach:** Ab dem Datum gilt der neue Satz; das bisherige Entgelt endet am Vortag. Beträge rechnen immer mit dem Satz am Trainingstag.

### Jahreserklärung erfassen / entfernen
- **So geht es:** Reiter **Trainer** → Spalte **Erklärung / Gutschrift** → **Erklärung JJJJ liegt vor** (unterschriebenes Papier); Entfernen über das Kreuz neben dem Haken.
- **Wer darf:** mit *Trainer und Trainerentgelte pflegen*; der Trainer selbst bestätigt unter **Meine Trainingszeiten** → **Bestätigen**.
- **Danach:** Der Hinweis „Jahreserklärung fehlt“ im Zahlungslauf verschwindet. Gespeichert werden Jahr, Pauschale, Weg (selbst/Papier), Zeitpunkt, wer erfasst hat und der genaue Text.

### Stand der Pauschale prüfen
- **So geht es:** Reiter **Trainer** → Spalte **Pauschale (Jahr)** ansehen; Maus über den Balken für die Aufteilung bezahlt / im Zahlungslauf / frei.
- **Wer darf:** alle mit *Abrechnung Jugendtraining anzeigen*.
- **Danach:** Nichts wird gesperrt. Liegt ein Trainer über der Grenze, entscheidet der Kassenwart, ob und wie weiter gezahlt wird (z. B. Wechsel der Vergütungsart).

### Gutschrift-Daten pflegen
- **So geht es:** Vergütungsart **Gutschrift** wählen → Knopf in **Erklärung / Gutschrift** → **Vereinbarung vom**, **Umsatzsteuer**, **USt-IdNr.** → **Speichern**.
- **Wer darf:** mit *Trainer und Trainerentgelte pflegen*.
- **Danach:** Neue Zeitnachweise des Trainers werden als **Gutschrift** erstellt. Bereits abgelegte Nachweise bleiben, bis du sie neu druckst.

### Trainer aufnehmen / entfernen
- **So geht es:** Reiter **Trainer** → Person → **Als Trainer aufnehmen**; Symbol zum Entfernen; Steuernummer und Portal-Benutzer zuordnen.
- **Wer darf:** wie Entgelte.
- **Danach:** Mit zugeordnetem Portal-Benutzer erfasst der Trainer selbst unter **Meine Zeiten**. Entfernte Trainer erscheinen nicht mehr in der Auswahl; ihre Zeiten bleiben.

## Gut zu wissen

- Für den Betrag zählt der Stundensatz, der am Tag des Trainings galt, nicht das Druckdatum.
- Der Zeitnachweis ist ein Nachweis für die Vereinsunterlagen, keine Rechnung; er trägt kein Vereinslogo. Nur mit hinterlegter Gutschrift-Vereinbarung wird er zur Gutschrift.
- Bei einer Gutschrift gilt der Stundensatz als Bruttobetrag: Die Umsatzsteuer wird herausgerechnet, der überwiesene Betrag bleibt gleich.
- Widerspricht der Trainer einer Gutschrift, verliert sie die Wirkung einer Rechnung; dann schreibt er selbst eine Rechnung.
- Ein erneuter Druck erzeugt eine neue Fassung desselben Paperless-Dokuments.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Die Ferien fehlen im Plan. | **Ferien laden** (Trainingsplan) bzw. **Ferien synchronisieren** (Import). Die Daten kommen über n8n. |
| Eine Stunde ist rot, obwohl trainiert wurde. | Prüfe, ob der Platz gebucht war oder der Tag im Trainingsplan frei ist. |
| „€/Std. fehlt“. | Für den Trainer gibt es zum Datum kein Entgelt. Im Reiter **Entgelte** anlegen. |
| **Bezahlt** ist grau. | Der Monat ist noch nicht freigegeben, oder Paperless ist nicht eingerichtet. |
| Das QR-Code-Symbol ist grau. | Der Monat ist noch nicht freigegeben oder nicht in Paperless abgelegt. |
| Das QR-Code-Symbol fehlt. | Der Monat ist schon bezahlt, oder dir fehlt das Recht *Bankdaten im Klartext anzeigen*. |
| Statt des QR-Codes steht „keine IBAN hinterlegt“ oder „IBAN ungültig“. | Trage die Bankverbindung des Trainers in [Mitglieder](kapitel:tco-mitglieder) ein. |
| „… steht bereits im Zahlungslauf“. | Der Betrag wird dort überwiesen. Willst du doch einzeln zahlen, storniere erst den Zahlungslauf. |
| „Stunden oder Entgelt haben sich … geändert“. | Drucke den Zeitnachweis neu und übertrage ihn nach Paperless. |
