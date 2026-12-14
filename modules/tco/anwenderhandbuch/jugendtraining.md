---
titel: Jugendtraining und Trainingsplan
teil: 4
reihenfolge: 140
apps: /tco/trainingsplan, /tco/jugendtraining
fuer: Jugendwart, Kassenwart
stand: 2026-12-14
---
Hier erstellt der Jugendwart den **Trainingsplan** für das Jahr (wann trainiert wird und wann nicht) und rechnet in der **Abrechnung Jugendtraining** die Stunden der Honorartrainer ab – mit Prüfung gegen Hallenbuchungen und Trainingsplan, Zeitnachweis in Paperless und Zahlungsvermerk.

Du findest beide Apps im Menü unter **Jugend**.

![Abrechnung Jugendtraining: Kalender des Monats und erfasste Trainingszeiten (Beispiel mit erfundenen Namen, Beträge verfremdet)](bilder/jugendtraining.png)

## Trainingsplan erstellen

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

### Wochenraster

Je Kalenderwoche eine Zeile je Trainingsart und Tag; trage die Dauer direkt ein. Ferientage sind hervorgehoben. Über **Wochentage** wählst du, welche Tage angezeigt werden.

### Kalenderprüfung

Je Tag: **Abgerechnet**, **Kalender** (gebuchte Stunden), **Differenz**, **Zeiten im Kalender**, **Ergebnis** und **Vermerk im Kalender**. Rot heißt Klärungsbedarf, etwa Training an einem trainingsfreien Tag oder ohne Hallenbuchung; gelb ist nur ein Hinweis. Die Prüfung ändert nichts.

### Abrechnung

| Spalte | Inhalt | Was du anklicken kannst |
| --- | --- | --- |
| **Trainer**, **Stunden**, **Betrag** | Summen des Monats | – |
| **Beleg** | Belegnummer und Stand in Paperless | – |
| **Freigabe** | **Offen – Trainer kann ändern** oder **Freigegeben – gesperrt** | Auswahl |
| **Zeitnachweis** | Druck (PDF erzeugen und ablegen), abgelegtes Dokument ansehen, **WhatsApp** (letzte Fassung an den Trainer) | Knöpfe |
| **Bezahlt** | Datum und **Bezahlt** bzw. das Zahlungsdatum | Datum, Knopf |

### Entgelte und Trainer

- **Entgelte**: je Trainer **Gültig ab**, **Gültig bis**, **€ je Std.** und **Status**. **Neues Entgelt für** einen Trainer **gültig ab** einem Datum; der bisherige Satz endet am Vortag.
- **Trainer**: **Aktuelles Entgelt**, **Steuernummer (für den Zeitnachweis)**, **Portal-Benutzer (Meine Trainingszeiten)**; Trainer hinzufügen oder entfernen.

```ablauf
Trainer: Stunden erfassen
Jugendwart: Kalenderprüfung
Jugendwart: Zeitnachweis freigeben
Kassenwart: Als bezahlt kennzeichnen
```

## So läuft der Monat

1. Trainer erfassen ihre Stunden unter [Meine Zeiten](kapitel:tco-meine-zeiten), oder du importierst sie.
2. Prüfe in der **Kalenderprüfung** und kläre rote Tage.
3. Setze die Freigabe auf **Freigegeben – gesperrt** und drucke den Zeitnachweis. Er wird als PDF in Paperless abgelegt; der Dateiname folgt dem Muster JJJJ_MM_TCO_ + Initialen.
4. Schicke ihn per **WhatsApp** an den Trainer.
5. Nach der Zahlung kennzeichnet der Kassenwart den Monat als **Bezahlt**; das Datum steht dann auf dem Zeitnachweis (neue Fassung in Paperless).

## Gut zu wissen

- Für den Betrag zählt der Stundensatz, der am Tag des Trainings galt, nicht das Druckdatum.
- Der Zeitnachweis ist ein Nachweis für die Vereinsunterlagen, keine Rechnung; er trägt kein Vereinslogo.
- Ein erneuter Druck erzeugt eine neue Fassung desselben Paperless-Dokuments.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Die Ferien fehlen im Plan. | **Ferien laden** (Trainingsplan) bzw. **Ferien synchronisieren** (Import). Die Daten kommen über n8n. |
| Eine Stunde ist rot, obwohl trainiert wurde. | Prüfe, ob der Platz gebucht war oder der Tag im Trainingsplan frei ist. |
| „€/Std. fehlt“. | Für den Trainer gibt es zum Datum kein Entgelt. Im Reiter **Entgelte** anlegen. |
| **Bezahlt** ist grau. | Der Monat ist noch nicht freigegeben, oder Paperless ist nicht eingerichtet. |
