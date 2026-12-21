---
titel: Produkte und Wertelisten
teil: 4
reihenfolge: 20
apps: /transport/stammdaten
fuer: Administrator, Büro
stand: 2026-12-21
---
Hier pflegst du die Auswahllisten von Euroflex: die **Produkte** (Holzträger mit Preis und Gültigkeit) und die **Wertelisten** für Fahrzeugtyp, Ladegut, Ladeweise und Palettentausch. Was hier steht, erscheint in den Aufträgen zur Auswahl.

Du findest die App im Menü unter **Euroflex → Produkte und Wertelisten** (Seitentitel „Stammdaten Transport“).

![Produkte und Wertelisten, Reiter Produkte mit Schlüssel, Bezeichnung, Preis, Gültig bis und Status (Testdaten)](bilder/stamm-produkte.png)

## Die Seite auf einen Blick

| Bereich | Was du dort findest |
| --- | --- |
| Kopf | **Einstellungen** springt zu Firmendaten, Bank, Logo, Auftragsbedingungen und E-Mail-Texten (**Administration → Einstellungen → Euroflex**) |
| Reiter **Produkte** | Holzträger-Produkte mit **Produkt hinzufügen** und **Sichern** |
| Reiter **Wertelisten** | je Liste eine Karte mit **Einfügen**, den Werten und **Anlegen** |

Während du die Listen bearbeitest, sind sie für andere gesperrt (Hinweis oben); die Felder sind dann bei den anderen grau.

## Produkte

![Reiter Produkte nach „Produkt hinzufügen“: unten eine neue, leere Zeile (Testdaten)](bilder/stamm-produkt-neu.png)

| Spalte | Bedeutung |
| --- | --- |
| **Schlüssel** | Kurzname, wird in Aufträgen gespeichert |
| **Bezeichnung** | Text auf der Rechnung |
| **Preis** | Einzelpreis in EUR, Vorschlag für neue Holzträgeraufträge |
| **Gültig bis** | leer = unbegrenzt; danach erscheint das Produkt nicht mehr in neuen Aufträgen |
| **Status** | **gültig** oder **abgelaufen** |

### Produkt hinzufügen und sichern

- **So geht es:** **Produkt hinzufügen**, Schlüssel, Bezeichnung und Preis eintragen, bei Bedarf **Gültig bis**. Der Papierkorb am Zeilenende entfernt ein Produkt. Zum Schluss **Sichern**.
- **Wer darf:** Recht **Stammdaten pflegen**.
- **Danach:** Neue Holzträgeraufträge bringen alle gültigen Produkte mit diesem Preis mit. Bestehende Aufträge behalten ihre Preise.

> Preisänderung zu einem Stichtag: altes Produkt mit **Gültig bis** beenden und ein neues mit dem neuen Preis anlegen.

## Wertelisten

![Reiter Wertelisten mit Fahrzeugtypen, Ladegut, Ladeweisen und Palettentausch (Testdaten)](bilder/stamm-werte.png)

Es gibt vier Listen: **Fahrzeugtypen**, **Ladegut**, **Ladeweisen**, **Palettentausch**. Jeder Wert hat einen Schlüssel (links, fest), einen Text und das Häkchen **aktiv**.

### Wert anlegen

- **So geht es:** in der Karte unten in **Neuer Wert** tippen, **Anlegen**.
- **Wer darf:** Recht **Stammdaten pflegen**. Fehlt ein Wert beim Erfassen eines Auftrags, legt **Neu** neben der Auswahl ihn dort direkt an (Recht **Aufträge anlegen und ändern**).
- **Danach:** Der Wert bekommt den nächsten freien Schlüssel und ist sofort in den Aufträgen wählbar.

### Wert ändern oder abschalten

- **So geht es:** Text ändern oder **aktiv** abhaken, dann das Diskettensymbol der Zeile.
- **Wer darf:** Recht **Stammdaten pflegen**.
- **Danach:** Inaktive Werte stehen in neuen Aufträgen nicht mehr zur Auswahl; alte Aufträge zeigen sie weiter.

### Einfügen (mehrere Werte auf einmal)

![Dialog „Werte einfügen“ mit einer Zeile je Wert und der Prüfung „wird angelegt“ (Testdaten)](bilder/stamm-einfuegen.png)

- **So geht es:** **Einfügen** an der Karte, eine Zeile je Wert einfügen (z. B. aus Excel oder einer E-Mail). Mit „Schlüssel;Text“ oder zwei Spalten aus Excel wird der Schlüssel übernommen, sonst fortlaufend vergeben. Die Tabelle darunter zeigt je Zeile **wird angelegt**, **schon vorhanden** oder **zu lang (max. 60)**. **n Wert(e) anlegen**.
- **Wer darf:** Recht **Stammdaten pflegen**.
- **Danach:** Die neuen Werte stehen in der Liste; vorhandene bleiben unverändert.

## Gut zu wissen

- Firmendaten, Bank, Logo, Auftragsbedingungen und E-Mail-Texte stehen nicht hier, sondern unter **Administration → Einstellungen → Euroflex**, siehe [Einrichtung von Euroflex](kapitel:transport-einrichtung).
- Jede Änderung steht im Änderungsbeleg (Objekte „Produkt“ und „Listenwert“).

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Felder sind grau | Ein anderer Benutzer hat die Liste geöffnet (Hinweis oben) – warten oder ihn bitten, die Seite zu verlassen. |
| Produkt fehlt im neuen Holzträgerauftrag | **Gültig bis** liegt in der Vergangenheit (Status **abgelaufen**). |
| Wert fehlt in der Auswahl | Häkchen **aktiv** fehlt. |
