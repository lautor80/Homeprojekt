---
titel: FI-Belege und Bankimport
teil: 5
reihenfolge: 30
apps: /tco/fi
fuer: Kassenwart
stand: 2026-12-13
---
Hier führt der Kassenwart die Buchhaltung: Kontoauszüge importieren, Zahlungen den Rechnungen zuordnen, Belege aus Paperless verknüpfen und Buchungen prüfen.

Du findest die App im Menü unter **Finanzen → FI-Belege**.

![FI-Belege: Kontobewegungen mit Gegenkonto, Beleg und Rechnung (Beispiel mit erfundenen Namen, Beträge verfremdet)](bilder/fi-belege.png)

## Kontoauszug importieren

1. Exportiere die Umsätze im Online-Banking als CSV.
2. Lade die Datei über den **Bankimport** hoch.
3. Das Portal ordnet jede Zahlung zu: zuerst über die Rechnungsnummer im Verwendungszweck, dann über den Namen des Zahlers, zuletzt über Betrag und Datum.
4. Prüfe die Vorschläge und übernimm sie. Bei einer Hallenrechnung wird die Zahlung nach Erlöskonten aufgeteilt.

```ablauf
Kassenwart: Umsätze importieren
Portal: Zahlungen zuordnen
Kassenwart: Belege verknüpfen
Kassenprüfer: Stichprobe prüfen
```

## Buchungen ansehen

- Wähle Zeitraum und Konto. Bei Geldkonten siehst du Anfangsbestand, Tagessaldo und aktuellen Saldo, bei allen anderen die Summe im Zeitraum.
- Jede Buchung zeigt den Beleg aus Paperless und verknüpfte Objekte, etwa eine Schadensmeldung oder eine Hallenrechnung.
- Offene Belege aus Paperless, die noch keiner Buchung zugeordnet sind, stehen im Arbeitsvorrat.

## Gut zu wissen

- Die Buchhaltung ist eine Einnahmen-Ausgaben-Rechnung. Gebucht wird, wenn das Geld fließt.
- Welche Konten der Bankimport vorschlägt, regelt die Kontenfindung in den Einstellungen.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Eine Zahlung wird keiner Rechnung zugeordnet. | Der Verwendungszweck enthält keine Rechnungsnummer. Ordne sie von Hand zu. |
| Der Saldo stimmt nicht mit der Bank überein. | Prüfe den Jahresanfangsbestand im Kontenstamm. |
