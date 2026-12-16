---
titel: Arbeitsstunden verwalten
teil: 4
reihenfolge: 60
apps: /tco/arbeitsstunden
fuer: Vorstand, Kassenwart
stand: 2026-12-15
---
Hier legt der Vorstand fest, wie viele Arbeitsstunden jedes Mitglied im Jahr leisten soll, bestätigt gemeldete Stunden, erfasst Stunden von Hand und sieht, wer noch Fehlstunden hat. Nicht geleistete Stunden kann der Kassenwart als Forderung stellen; eingezogen werden sie mit der Sollstellung.

Du findest die App im Menü unter **Mitglieder → Arbeitsstunden**.

![Arbeitsstunden: Meldungen zum Bestätigen und Jahresübersicht mit Soll, Ist, Fehlstunden und Betrag (Beispiel mit erfundenen Namen, Testdaten)](bilder/arbeitsstunden-verwalten.png)

## Die Seite auf einen Blick

![Arbeitsstunden: Kennzahlen oben, Meldungen zum Bestätigen und die Jahresübersicht mit Soll, Ist, Fehlstunden und Betrag (erfundene Namen, Testdaten)](bilder/arbeitsstunden-ueberblick.png)

| Bereich | Was du dort findest |
| --- | --- |
| Kopf rechts | **Stunden erfassen**, **Einstellungen …** (Jahr), **Fehlbeträge einziehen**, **CSV** (Jahresübersicht für Excel, nur Auswertung) |
| Filter | **Jahr**, **Suche** (Name oder Mitgliedsnummer), **Anzeigen**: alle, pflichtig, mit Fehlstunden, befreit, außerhalb der Altersgrenzen |
| Kennzahlen | **Soll erfüllt** (n von m Pflichtigen), **Fehlstunden**, **Betrag (Auswertung)** |
| **Meldungen der Mitglieder – zu bestätigen** | neue Meldungen aus [Meine Arbeitsstunden](kapitel:tco-meine-arbeitsstunden) |
| **Jahresübersicht** | je Mitglied Soll und Ist |

### Jahresübersicht

| Spalte | Inhalt |
| --- | --- |
| **Mitglied** | Name, Nummer |
| **Status** | pflichtig, befreit, außerhalb der Altersgrenze, eingetreten/ausgetreten im Jahr |
| **Soll** | Stunden laut Einstellung, anteilig bei Ein- oder Austritt |
| **Eigene**, **Projekte**, **Ist** | bestätigte eigene Stunden, angerechnete Projektstunden, Summe |
| **Gemeldet** | noch nicht bestätigte Stunden |
| **Fehlstunden**, **Betrag** | was fehlt und was es kosten würde |

Ein Klick auf eine Zeile öffnet das Mitglied mit allen Stunden und der Befreiung.

## Das Jahr einstellen

Über **Einstellungen …** legst du je Jahr fest:

![Dialog „Einstellungen Arbeitsstunden 2026“ mit Soll, Betrag, Altersgrenzen, Erlöskonto und Projektstunden (Testdaten)](bilder/arbeitsstunden-einstellungen.png)

| Einstellung | Bedeutung |
| --- | --- |
| **Soll-Stunden je Mitglied und Jahr** | 0 heißt: keine Pflicht |
| **Betrag je nicht geleisteter Stunde (€)** | so viel kostet eine Fehlstunde |
| **Pflichtig ab Alter** / **Pflichtig bis Alter** | Vorgabe 18 bis 65 (im Jahr erreichtes Alter) |
| **Erlöskonto für Fehlbeträge** | nur nötig, wenn eingezogen wird |
| **Bestätigte Projektstunden (App Projekte) anrechnen** | Stunden aus [Projekten](kapitel:tco-haushalt-projekte) zählen mit |

Ist für ein Jahr noch nichts gesichert, sind die Werte des Vorjahres vorbelegt.

## Meldungen bestätigen

![Meldungen der Mitglieder mit Bestätigen und Ablehnen je Zeile (Testdaten)](bilder/arbeitsstunden-meldungen.png)

1. Neue Meldungen erscheinen oben und im Arbeitsvorrat.
2. Prüfe Datum, Stunden und Tätigkeit und wähle **Bestätigen** oder **Ablehnen** (mit Begründung).

## Stunden erfassen

Für Stunden, die auf Papier gemeldet wurden:

![Dialog „Stunden für ein Mitglied erfassen“ mit Sichern und Sichern und weiter (Testdaten)](bilder/arbeitsstunden-erfassen.png)

1. Klicke **Stunden erfassen** und wähle das **Mitglied**.
2. Gib Datum und Stunden ein, optional den **Arbeitseinsatz (Vereinskalender)** und die **Tätigkeit**.
3. **Sichern** – oder **Sichern und weiter**, um dieselben Angaben für das nächste Mitglied zu behalten (z. B. alle Helfer eines Einsatzes).

Von der Verwaltung erfasste Stunden sind gleich bestätigt und zählen im Jahr ihres Datums.

## Ein Mitglied im Detail

![Ein Mitglied im Detail: Status, Soll, Ist, Fehlstunden, Befreiung und die einzelnen Stunden (Testdaten)](bilder/arbeitsstunden-mitglied.png)

- **Befreiung**: Grund eintragen (kurz, z. B. Vorstand, Ehrenmitglied – keine Einzelheiten zur Gesundheit) und sichern; aufheben mit dem zweiten Knopf.
- **Stunden**: alle Einträge mit Status; **Bestätigen**, **Ablehnen** oder **Eintrag löschen**. **Stunden erfassen** für genau dieses Mitglied.
- **Angerechnete Projektstunden**: bestätigte Stunden aus Projekten.

## Fehlbeträge einziehen

![Dialog „Fehlbeträge 2026 einziehen“: Hinweise zu Erlöskonto und laufendem Jahr, je Mitglied Fehlstunden, Betrag und Stand (Testdaten)](bilder/arbeitsstunden-einzug.png)

1. Klicke **Fehlbeträge einziehen**. Ohne Erlöskonto weist ein Hinweis auf die Einstellungen.
2. Läuft das Jahr noch, musst du **Trotzdem jetzt stellen** anhaken.
3. Je Mitglied: **Fehlstunden**, **Betrag heute**, **Gestellt** und **Stand**. Nimm einzelne heraus.
4. Stelle die Forderungen. Sie werden mit der nächsten [Sollstellung](kapitel:tco-beitraege-sollstellung) unter „Sonstige Forderungen“ eingezogen.

Je Forderung kannst du eine Zahlung außerhalb der Lastschrift (bar, Überweisung) als **bezahlt** vermerken, das zurücknehmen oder die Forderung zurücknehmen.

```ablauf
Mitglied: Stunden melden
Vorstand: Bestätigen
Vorstand: Fehlstunden auswerten
Kassenwart: Fehlbeträge stellen
Kassenwart: Einzug mit der Sollstellung
```

## Funktionen im Einzelnen

Drei Rechte steuern die App (Administration → Rollen): **Pflicht-Arbeitsstunden ansehen** (Jahresübersicht, Befreiungen, CSV), **Pflicht-Arbeitsstunden pflegen** (Einstellungen, Befreiungen, Stunden erfassen, Meldungen bestätigen oder ablehnen) und **Fehlbeträge einziehen** (Forderungen stellen, zurücknehmen, als bezahlt vermerken). Üblich: Vorstand pflegt, der Kassenwart zieht ein.

![Knöpfe oben: Stunden erfassen, Einstellungen, Fehlbeträge einziehen und CSV, darunter Jahr, Suche und Anzeige (Testdaten)](bilder/arbeitsstunden-kopf.png)

### Einstellungen
- **So geht es:** **Einstellungen …** im Kopf, Werte des Jahres eintragen, **Sichern**.
- **Wer darf:** Recht *Pflicht-Arbeitsstunden pflegen*.
- **Danach:** Soll, Fehlstunden und Betrag aller Mitglieder werden mit den neuen Werten gerechnet. Ein Erlöskonto, das es im Kontenstamm nicht gibt, lehnt das Portal ab.

### Stunden erfassen
- **So geht es:** **Stunden erfassen** im Kopf (oder im Mitglied), Mitglied, Datum, Stunden und Tätigkeit oder Arbeitseinsatz wählen, **Sichern** bzw. **Sichern und weiter**.
- **Wer darf:** Recht *Pflicht-Arbeitsstunden pflegen*.
- **Danach:** Die Stunden sind sofort bestätigt und zählen im Jahr ihres Datums. Das Mitglied sieht sie unter [Meine Arbeitsstunden](kapitel:tco-meine-arbeitsstunden).

### Meldung bestätigen
- **So geht es:** Bei der Meldung oben oder im Mitglied **Bestätigen**.
- **Wer darf:** Recht *Pflicht-Arbeitsstunden pflegen*.
- **Danach:** Die Stunden zählen zum Ist, die Meldung verschwindet aus dem Arbeitsvorrat. Das Mitglied sieht den Status in seiner App; eine E-Mail geht nicht hinaus. Ändern kann es bestätigte Stunden nicht mehr.

### Meldung ablehnen
- **So geht es:** **Ablehnen**, Begründung eingeben, bestätigen.
- **Wer darf:** Recht *Pflicht-Arbeitsstunden pflegen*.
- **Danach:** Die Stunden zählen nicht; das Mitglied sieht „abgelehnt“ mit deiner Begründung. Ohne Begründung geht es nicht.

### Eintrag löschen
- **So geht es:** Im Mitglied das Papierkorbsymbol am Eintrag.
- **Wer darf:** Recht *Pflicht-Arbeitsstunden pflegen*.
- **Danach:** Der Eintrag ist weg und zählt nicht mehr, auch wenn er bestätigt war. Eine schon gestellte Forderung ändert sich dadurch nicht, im Dialog **Fehlbeträge einziehen** steht dann „gestellter Betrag weicht vom heutigen Stand ab“.

### Befreien, Grund ändern und Befreiung aufheben
- **So geht es:** Im Mitglied unter **Befreiung** einen kurzen Grund eintragen und **Befreien** (bzw. **Grund ändern**); **Befreiung aufheben** nimmt sie zurück.
- **Wer darf:** Recht *Pflicht-Arbeitsstunden pflegen*.
- **Danach:** Das Mitglied hat für dieses Jahr kein Soll und keine Fehlstunden. Die Befreiung gilt nur für das gewählte Jahr.

### CSV
- **So geht es:** **CSV** im Kopf.
- **Wer darf:** Recht *Pflicht-Arbeitsstunden ansehen*.
- **Danach:** Die Jahresübersicht kommt als Datei für Excel. Es wird nichts gebucht.

### Fehlbeträge einziehen (Forderungen stellen)
- **So geht es:** **Fehlbeträge einziehen**, Mitglieder ab- oder anhaken, bei laufendem Jahr **Trotzdem jetzt stellen** anhaken, dann **n Forderungen stellen (Betrag)**.
- **Wer darf:** Recht *Fehlbeträge einziehen*.
- **Danach:** Je Mitglied entsteht eine Forderung auf das Erlöskonto. Eingezogen wird sie mit dem nächsten Lauf unter [Sollstellung](kapitel:tco-beitraege-sollstellung) (Haken „Sonstige Forderungen“). Ohne Erlöskonto oder Betrag je Stunde stellt das Portal nichts.

### Zurücknehmen
- **So geht es:** Im Dialog **Fehlbeträge einziehen** bei einer gestellten Forderung **Zurücknehmen**.
- **Wer darf:** Recht *Fehlbeträge einziehen*.
- **Danach:** Die Forderung ist storniert und das Mitglied wieder „neu“, z. B. um mit geändertem Betrag neu zu stellen. Steht sie schon in einem Lastschriftlauf, muss zuerst der Lauf in der Sollstellung storniert werden.

### Bezahlt und Vermerk zurücknehmen
- **So geht es:** Bei einer gestellten Forderung **Bezahlt**; bei einer bezahlten **Vermerk zurücknehmen**.
- **Wer darf:** Recht *Fehlbeträge einziehen*.
- **Danach:** Die Forderung gilt mit heutigem Datum als außerhalb der Lastschrift bezahlt und wird nicht mehr eingezogen; die Buchung in FI nimmst du von Hand vor. Zurücknehmen macht sie wieder offen.

## Gut zu wissen

- Wer im Lauf des Jahres eintritt oder austritt, hat anteilig weniger Soll.
- Die App rechnet nur aus. Abgebucht wird erst, wenn der Kassenwart die Fehlstunden als Forderung stellt.
- Noch nicht bestätigte Meldungen zählen nicht; bestätige sie vor dem Einziehen.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Für das neue Jahr steht nichts. | Öffne die Einstellungen. Das Portal schlägt die Werte des Vorjahres vor. |
| **Fehlbeträge einziehen** fehlt. | Der Betrag je Stunde ist 0, oder dir fehlt das Recht zum Abrechnen. |
| Ein Mitglied hat zu viel Soll. | Prüfe Eintritt, Austritt und Alter im Mitgliederstamm, oder befreie es mit Grund. |
