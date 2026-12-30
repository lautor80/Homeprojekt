---
titel: Euroflex auf einen Blick
teil: 1
reihenfolge: 10
sichtbar: /transport/auftraege, /transport/posteingang, /transport/kontakte, /transport/stammdaten
fuer: alle Euroflex-Benutzer
stand: 2026-12-30
---
Die Auftragsverwaltung Euroflex begleitet einen Transport von der Bestellung des Kunden bis zum Zahlungseingang: Auftrag erfassen, Unternehmer beauftragen, Transportauftrag und Lieferschein drucken oder versenden, Rechnung und E-Rechnung erzeugen, Zahlung erfassen. Eingehende E-Mails mit Ablieferbelegen und Rechnungen landen im Posteingang und werden dort dem richtigen Auftrag zugeordnet.

Du findest die Apps im Menü unter **Euroflex** und als Kacheln auf der Startseite.

![Startseite mit den Kacheln von Euroflex (Testdaten)](bilder/start-kacheln.png)

## Die Apps von Euroflex

![Menü Euroflex mit Aufträgen, Posteingang, Kontakten sowie Produkten und Wertelisten (Testdaten)](bilder/start-menue.png)

| App | Wofür | Kapitel |
| --- | --- | --- |
| **Aufträge** (Kachel **Auftragsverwaltung**) | Fracht- und Holzträgeraufträge anlegen, abrechnen, drucken, versenden | [Auftragsliste](kapitel:transport-auftraege), [Auftrag erfassen und bearbeiten](kapitel:transport-auftrag-bearbeiten), [Rechnungen und Zahlungen](kapitel:transport-rechnungen), [Drucken, Ablage und Versand](kapitel:transport-drucken-versenden) |
| **Posteingang** | E-Mails aus Outlook prüfen, dem Auftrag zuordnen und ablegen | [Posteingang](kapitel:transport-posteingang) |
| **Kontakte** | Kunden, Unternehmer und Rechnungsempfänger | [Kontakte](kapitel:transport-kontakte) |
| **Produkte und Wertelisten** | Holzträger-Produkte mit Preisen, Fahrzeugtypen, Ladegut, Ladeweisen, Palettentausch | [Produkte und Wertelisten](kapitel:transport-produkte-wertelisten) |

Die Einrichtung (Firmendaten, E-Mail-Texte, Mail-Workflows, Schnittstellen) erledigt ein Administrator, siehe [Einrichtung von Euroflex](kapitel:transport-einrichtung).

## So läuft ein Auftrag durch

![Auftragsliste mit offenen, zur Rechnung bereiten und fakturierten Aufträgen (Testdaten)](bilder/start-ablauf.png)

```ablauf
Disposition: Auftrag anlegen (von Hand oder aus dem Beleg des Kunden)
Disposition: Transportauftrag an den Unternehmer senden
Unternehmer: Ware laden und abliefern, Ablieferbeleg und Rechnung mailen
Disposition: E-Mail im Posteingang dem Auftrag zuordnen
Buchhaltung: Rechnung erzeugen und versenden
Buchhaltung: Zahlungseingang erfassen
```

1. **Auftrag anlegen**: in der Auftragsliste über **Neu → Frachtauftrag** bzw. **Holzträgerauftrag**, oder **Frachtauftrag aus Beleg…**, wenn der Kunde seine Bestellung als PDF geschickt hat.
2. **Transportauftrag** an den Unternehmer: über **Versenden…** oder **Drucken → Transportauftrag**.
3. **Belege sammeln**: Ablieferbelege, Lieferscheine und Rechnungen des Unternehmers kommen per E-Mail in den **Posteingang** und werden am Auftrag abgelegt. Fahren mehrere LKW, hakst du je Unternehmer **Rechnung da** ab.
4. **Abrechnen**: Sind die Papiere da, wird der Auftrag in der Liste grün (**bereit**). Dann **Einzelrechnungen** oder **Sammelrechnung**; die Rechnung geht als PDF mit eingebetteter E-Rechnung (ZUGFeRD) an den Kunden bzw. den abweichenden Rechnungsempfänger.
5. **Zahlung**: Ist das Geld da, **Zahlung → Als bezahlt markieren**. Die Spalte **Abrechnung** zeigt jederzeit, was angelegt, abgerechnet, bezahlt oder überfällig ist.

## Wer darf was?

![Rollenpflege, Bereich Euroflex mit den Rechten je App (Testdaten)](bilder/start-rechte.png)

Was du siehst, hängt von deinen Rechten ab. Die Rechte vergibt ein Administrator unter **Administration → Rollen** im Bereich **Euroflex**.

| Recht | Was es erlaubt |
| --- | --- |
| Aufträge anzeigen und drucken | Auftragsliste und Aufträge ansehen, drucken |
| Aufträge anlegen und ändern | neue Aufträge, Änderungen, Fahrten zusammenführen, **Rechnung da** abhaken, ausblenden (ohne Rechnung abschließen), Dateien ablegen, Paperless-Dokumente verknüpfen |
| Rechnungen erstellen | Einzel- und Sammelrechnungen, Rechnung korrigieren |
| Rechnungen entfernen | Rechnung löschen, Aufträge wieder offen |
| Zahlungseingang erfassen und zurücknehmen | Menü **Zahlung** |
| Versenden (E-Mail, Paperless) | **Versenden…**, **E-Mail mit Anhängen…**, E-Rechnung, Rechnung an Paperless |
| Posteingang anzeigen / bearbeiten | App **Posteingang** lesen bzw. E-Mails ablegen und ignorieren |
| Kontakte anzeigen / anlegen und ändern | App **Kontakte** |
| Stammdaten pflegen | **Produkte und Wertelisten** und die Einstellungen von Euroflex |

Daneben gibt es Rechte für Zusatzanzeigen (Lade- und Entladezeiten, Abrechnungsstatus, Belege in Paperless), für **Tabellen anpassen** und für **Auftrag aus Beleg**. Einzelne Funktionen kann der Administrator außerdem ganz abschalten (**Administration → Funktionen**); dann fehlen Knopf und Spalte für alle.

## Deinen Arbeitsplatz einrichten

![Dialog „Ablageordner“: Ordner auf dem PC für Ausdrucke und abgelegte Dateien (Testdaten)](bilder/start-ablageordner.png)

Euroflex kann jeden Ausdruck und jede abgelegte Datei zusätzlich in einem **Ordner auf deinem PC** speichern, z. B. im OneDrive-Ordner „Aufträge und Co“. Je Auftrag entsteht dort `<Ordner>\<Jahr>\<Auftragsnummer>\`.

1. Öffne **Aufträge** und klicke oben rechts auf **Ablageordner**.
2. Klicke auf **Ordner wählen** und wähle den Ordner im Fenster des Browsers. Bestätige die Frage des Browsers nach dem Zugriff.
3. Schließe den Dialog mit **Schließen**.

- Der Ordner gilt **für dich auf diesem PC und Browser**. Teilen sich mehrere einen PC, wählt jeder seinen eigenen.
- Nach einem Neustart des Browsers fragt er beim ersten Druck einmal nach dem Zugriff, oder du klickst im Dialog auf **Zugriff erlauben**.
- **Nicht mehr verwenden** löst den Ordner nur für dich.
- Das geht nur in **Microsoft Edge** und **Google Chrome** am PC. Ohne Ordner läuft alles weiter, du bekommst die PDFs dann als Vorschau und Download.

> Ist für Euroflex ein eigenes Paperless eingerichtet, landen Ausdrucke und Dateien zusätzlich dort, dem Auftrag zugeordnet.

## Hilfe im Portal

![Knopf „Hilfe“ öffnet das Kapitel zur App (Testdaten)](bilder/start-hilfe.png)

- **Hilfe** oben rechts in jeder Euroflex-App und das **Fragezeichen** in der Kopfzeile öffnen das passende Kapitel dieses Handbuchs; im Auftrag selbst nutzt du das Fragezeichen.
- **Hilfe und Videos → Handbuch öffnen** zeigt das ganze Handbuch mit Suche, **Als PDF** druckt es.
- **Änderungshistorie** (Uhr-Symbol) im Auftrag und im Kontakt zeigt, wer wann was geändert hat.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Eine App fehlt im Menü | Dir fehlt das Recht oder die Funktion ist abgeschaltet – frag den Administrator. |
| „Firmendaten (Name, Bank) fehlen noch“ über der Auftragsliste | Der Administrator trägt sie unter **Administration → Einstellungen → Euroflex → Firma und Bank** ein. |
| Ausdrucke landen nicht im Ordner | **Ablageordner** öffnen: Ist ein Ordner gewählt und steht dort „Zugriff erteilt“? Sonst **Zugriff erlauben**. Nur Edge und Chrome. |
| Ein Auftrag ist gesperrt | Ein anderer Benutzer bearbeitet ihn gerade; der Hinweis oben im Auftrag nennt den Namen. |
