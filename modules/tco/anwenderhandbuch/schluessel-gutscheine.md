---
titel: Hallenschlüssel und Gutscheine verwalten
teil: 4
reihenfolge: 160
apps: /tco/hallenschluessel, /tco/gutscheine
fuer: Hallenwart, Kassenwart
stand: 2026-12-14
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

1. **Schlüssel ausgeben**: Person wählen, optional Schlüsselnummer und Bemerkung.
2. **Ausgabe erfassen**. Das Pfand kommt als Position auf die nächste Hallenrechnung der Person.
3. Die Person quittiert den Erhalt über einen Link, auch ohne Portalzugang.

### Ein Vorgang

Zeigt alle Angaben und das Protokoll. Knöpfe: **Beleg** (PDF), **Quittungslink erneut senden**, bei Rückgaben die Empfangsbestätigung des Vereins, **Rückgabe erfassen**, **Beleg in Paperless ablegen** und **Stornieren** (mit Grund, mindestens drei Zeichen).

### Rückgabe

**Rückgabe** bzw. **Rückgabe erfassen**: Datum, Zustand, Bemerkung; **Rückgabe erfassen**. Das Pfand wird auf der Hallenrechnung gutgeschrieben, und der Verein bestätigt den Empfang.

### Für Administratoren

- **FI-Abgleich**: Pfandbuchungen in den FI-Belegen mit Vorgängen verknüpfen; aus einer offenen Buchung einen Altfall-Vorgang anlegen.
- **Historische Ausgaben buchen**: alten Ausgaben ohne Rechnung Ausgeber und Wert geben und FI-Buchungen erzeugen.
- **Altdaten einfügen**: Liste aus Excel einfügen, **Vorschau**, übernehmen und danach je Vorgang das alte Dokument in Paperless ablegen.

## Gutscheine und Zehnerkarten

Oben: **Gutschein**, **Zehnerkarte**, Einstellung **Erlöskonto** der Wertgutscheine; Suche nach Nummer, Inhaber, für, von. Kennzahlen zeigen das offene Guthaben und die offenen Stunden – das, was der Verein noch einlösen muss.

| Spalte | Inhalt |
| --- | --- |
| **Nummer** | – |
| **Für / Inhaber** | Beschenkter bzw. zugeordnete Person |
| **Wert**, **Rest** | Wert bzw. Stunden und was noch übrig ist |
| **Preis** | Verkaufspreis (0 = verschenkt) |
| **Gültig bis** | – |
| **Stand** | bestellt, offen, eingelöst, verbraucht, storniert |

### Ausstellen

1. **Gutschein** oder **Zehnerkarte**.
2. **Wert (€)** (nur Gutschein), **Verkaufspreis (€, 0 = verschenkt)**, **Für (steht auf dem Gutschein)**, **Von**, **Widmung (optional)**, **Gültig bis**, **Erlöskonto** und **Zahlung** (**noch offen** oder heute bar, Überweisung, Rechnung).
3. **Ausstellen**. Das Portal vergibt Nummer und Einlösecode und zeigt den Gutschein als PDF zum Drucken.

### Ein Gutschein im Detail

Ein Klick öffnet ihn: PDF, Zahlung vermerken (**Heute bar bezahlt** bzw. zurücknehmen), Person zuordnen (dann muss sie nichts einlösen) und **Verbrauch je Rechnung**. **Stornieren** braucht einen Grund.

```ablauf
Hallenwart: Gutschein ausstellen
Beschenkter: Code einlösen
Portal: Auf Hallenrechnung verrechnen
```

## Gut zu wissen

- Jede Person hat höchstens einen Schlüssel. Den Stand siehst du auch im Mitgliederstamm, geändert wird er nur hier.
- Bestellungen der Mitglieder (unter [Meine Gutscheine](kapitel:tco-meine-gutscheine)) stehen mit Stand „bestellt“, bis die Zahlung eingeht.
- Auf schon versendeten Rechnungen bleibt die Einlösung auch nach einem Storno bestehen.
- Den Preis der Zehnerkarte pflegst du unter [Produkte und Preise](kapitel:tco-konten-produkte).

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Ein Gutschein lässt sich nicht umhängen. | Er ist schon auf einer versendeten Rechnung verrechnet. |
| Hinweis „kein Erlöskonto“. | Über das Zahnrad das Erlöskonto für Gutscheine festlegen. |
| Die Quittung bleibt aus. | **Quittungslink erneut senden**; nach Frist steht „Quittung überfällig“. |
