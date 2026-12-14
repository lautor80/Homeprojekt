---
titel: Clubhausabrechnung und Verzehrbuch
teil: 4
reihenfolge: 170
apps: /tco/clubhaus, /tco/verzehrbuch
fuer: Clubhauswart, Kassenwart
stand: 2026-12-14
---
Die **Clubhausabrechnung** erfasst die Getränkeeinkäufe des Clubhauswirts, rechnet Absatz, Provision und Forderung je Monat ab und zeigt die Entwicklung. Im **Verzehrbuch** rechnest du am Monatsende ab, was Mitglieder an der Theke angeschrieben haben.

Du findest beide Apps im Menü unter **Clubhaus**.

![Clubhausabrechnung: Getränkerechnungen links, Forderungsliste je Monat (Beispiel mit erfundenen Namen, Beträge verfremdet)](bilder/clubhaus.png)

## Clubhausabrechnung: die Seite auf einen Blick

Oben rechts: **Jahr** und das Zahnrad zu den Einstellungen. Links die **Rechnungen** des Jahres (Warnsymbol = prüfen, Büroklammer = Beleg verknüpft) mit **Aus Belegen anlegen**, **Belege zuordnen** und **Neu**. Rechts drei Reiter:

| Reiter | Inhalt |
| --- | --- |
| **Forderungsliste** | je **Monat** Reinigung, Provision, Forderung, Einzahlungen und **Offene Posten**; **Drucken** und **In Paperless ablegen**; darunter **Einnahmen und offene Posten** |
| **Getränkeabsatz** | je Produkt und Jahr der Absatz, umschaltbar **Kisten** / **Flaschen**; Diagramm **Entwicklung Absatz und durchschnittlicher EK-Preis** |
| **Getränke und Preise** | Getränkestamm (Gebinde, Preise) und die gemerkten Zuordnungen; **Speichern** |

### Getränkerechnungen erfassen

1. Getränkebelege landen über den Dokumenteneingang in Paperless. Eine KI liest die Positionen vor.
2. **Aus Belegen anlegen** legt daraus die Getränkerechnungen an. **Belege zuordnen** verknüpft Rechnungen ohne Beleg mit passenden Paperless-Dokumenten.
3. Öffne jede Rechnung mit Warnsymbol.
4. Unter **Zeilen laut Beleg** stehen **Text laut Beleg**, **Menge**, **Preis** und **abgerechnet als**. Ordne unklare Zeilen einem Produkt zu und hake **Merken** an, dann klappt es beim nächsten Beleg von selbst. **Zuordnung übernehmen** überträgt die gewählten Zeilen.
5. Prüfe **Rechnungsnummer**, **Rechnungsdatum** und die Positionen (**Produkt**, **Anzahl**, **EK-Preis (netto)** mit **Vorschlag**, **Positionspreis**, **Brutto**).
6. **Paperless-Belege**: **Beleg ermitteln**, aus Kandidaten **Hinzufügen** oder **Per ID zuordnen**.
7. **Speichern**.

Ohne Beleg legst du eine Rechnung mit **Neu** an; unter **Belegdaten importieren** fügst du JSON aus Paperless oder OCR-Text ein und **Positionen übernehmen**.

Die gemerkten Zuordnungen (**Wörter im Belegtext** → **abrechnen als**, **Flaschen je Kiste (Beleg)**) pflegst du im Reiter **Getränke und Preise**.

## Verzehrbuch: die Seite auf einen Blick

| Reiter | Wofür |
| --- | --- |
| **Positionen** | alles, was angeschrieben wurde; dazu **Top-Produkte** und **Umsatz je Tag** |
| **Belege** | Gastbelege und Sammelabrechnungen der Mitglieder |
| **Monatsabschluss** | fasst den Monat je Mitglied zusammen |
| **Preisliste** | Preise für die Theke |

### Positionen

| Spalte | Inhalt |
| --- | --- |
| **Datum** | mit Uhrzeit |
| **Person / Gast** | wer verzehrt hat |
| **Position**, **Anzahl**, **Preis**, **Betrag** | – |
| **Erfasst** | „selbst“ oder Name des Thekendienstes |
| **Status** | offen, abgerechnet, storniert |
| **Beleg** | PDF der Abrechnung |
| (Symbol) | stornieren (mit Grund) |

### Belege

**Beleg**, **Person**, **Art** (Gastbeleg oder Sammelabrechnung des Monats), **Datum**, **Betrag**, **Zahlart**, **Status**, **Versand** und **Aktionen**: PDF, erneut senden, **Als bezahlt kennzeichnen** (Datum und Zahlart), stornieren. Ein Klick zeigt die Verbräuche.

### Monatsabschluss

1. Wähle den Monat (Pfeile). Abgerechnet werden kann erst nach Monatsende.
2. **Offener Verzehr bis …**: je **Mitglied** **Positionen**, **Betrag**, **Zahlweise** (Lastschrift oder Überweisung), **E-Mail** (ohne Adresse: Ausdruck), **Status** und **Vorschau**. Hake an, wen du abrechnest.
3. **Vorschau-PDF (alle)** zeigt alle Abrechnungen.
4. Mit **Abrechnungen per E-Mail versenden** angehakt klickst du **Sammelabrechnungen erzeugen (n · Betrag)**.
5. **Sammelabrechnungen …** listet die erzeugten Abrechnungen mit PDF.

Lastschrift-Abrechnungen zieht die [Sollstellung](kapitel:tco-beitraege-sollstellung) unter „Verzehrabrechnungen Clubhaus“ ein; Überweisungen erscheinen im [Mahnwesen](kapitel:tco-mahnwesen), wenn sie offen bleiben.

```ablauf
Thekendienst: Verzehr anschreiben
Kassenwart: Monatsabschluss
Kassenwart: Abrechnungen per E-Mail
Kassenwart: Lastschrift einziehen
```

### Preisliste

**Preisliste (aktuell gültig)** mit **Rubrik**, **Produkt**, **Preis Mitglied**, **Preis Gast**, **Gültig ab** und **Schlüssel**. **Produkt anlegen** bzw. je Produkt **Preis ändern** (neuer Preis ab Datum). Darunter die **Einstellungen Verzehr**.

## Gut zu wissen

- Die Theke selbst bedienst du in der App [Theke](kapitel:tco-theke); Mitglieder sehen ihren Verzehr unter [Mein Verzehr](kapitel:tco-mein-verzehr).
- Was nach Monatsende nicht abgerechnet wurde, erscheint im nächsten Monatsabschluss als Übertrag.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Ein Beleg wird nicht angelegt. | Gutschriften, Lieferscheine und Belege ohne Auftragsnummer werden ausgelassen. Der Grund steht in der Meldung. |
| Die Menge stimmt nicht. | Prüfe das Gebinde, etwa Flaschen je Kiste, an der gemerkten Zuordnung. |
| **Sammelabrechnungen erzeugen** ist grau. | Der Monat ist noch nicht vorbei, oder niemand ist angehakt. |
