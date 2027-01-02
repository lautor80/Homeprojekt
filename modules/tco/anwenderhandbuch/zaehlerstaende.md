---
titel: Zählerstände
teil: 3
reihenfolge: 40
apps: /tco/zaehler
fuer: Platzwart, Vorstand
stand: 2027-01-02
---
Hier erfasst du die Stände von Strom, Gas, Wasser, Wärme und Photovoltaik und siehst, wie sich der Verbrauch entwickelt. Zu jedem Zähler hinterlegst du den Versorgungsvertrag; daraus rechnet das Portal Kosten, Nachzahlung und Kündigungsfrist.

Du findest die App im Menü unter **Instandhaltung → Zählerstände**.

![Zählerstände: je Zähler letzter Stand, Verbrauch, Prognose und Kosten-Prognose (Testdaten)](bilder/zaehlerstaende.png)

## Die Seite auf einen Blick

Oben stehen **Überfällige Ablesungen** und **Zähler gesamt (aktiv)**. Daneben:

![Kopf der Zählerstände: Zählerstand erfassen, Importieren, Ablesebogen und CSV-Export, Überfällige Ablesungen und Zähler gesamt, darunter die Reiter (Testdaten)](bilder/zaehler-kopf.png)

| Knopf | Wirkung |
| --- | --- |
| **Zählerstand erfassen** | Dialog zum Erfassen, siehe unten |
| Import (Symbol) | **Zählerstände aus einer CSV-Datei übernehmen**, siehe unten |
| **Ablesebogen** | PDF aller aktiven Zähler mit letztem Stand und freien Feldern zum Ausdrucken |
| **CSV-Export** | alle Zählerstände als CSV-Datei für Excel |

Die Reiter:

| Reiter | Inhalt |
| --- | --- |
| **Übersicht** | alle Zähler als Karten oder Liste |
| **Auswertung** | Verbrauch oder Kosten mehrerer Zähler im Vergleich |
| **Verträge** | Versorgungsvertrag je Zähler: Preise, Fristen, Hochrechnung, Tarifvergleich, Dokumente |
| **Ablesungen** | alle erfassten Stände |
| **Stammdaten** | Zähler anlegen und pflegen (nur Verwalter) |

## Übersicht

Filter: **Medium** (Strom, Gas, Wasser, Wärme, PV-Erzeugung, Heizöl, Sonstiges), **Standort**, **Auswahl** (**nur überfällige**, **inaktive zeigen**) und **Darstellung** (**Karten** oder **Liste**).

![Übersicht als Karten: ein Zähler überfällig (rot), die anderen mit Fälligkeit, Verbrauch, Prognose und Kurve der letzten 12 Monate (Testdaten)](bilder/zaehler-karten.png)

Jede Karte zeigt Bezeichnung, Nummer, Medium und Standort, die Fälligkeit, **Letzter Stand** mit Datum, **Verbrauch lfd. Jahr**, **Prognose Jahr** mit Veränderung zum Vorjahr, **Kosten-Prognose** und eine Kurve **Monatsverbrauch 12 Monate**. Ein Klick öffnet die Detailseite.

Die Fälligkeit steht als Ampel:

| Anzeige | Bedeutung |
| --- | --- |
| grün „fällig am …“ | nächste Ablesung später als in 7 Tagen |
| gelb „fällig in n Tagen“ / „heute fällig“ | bald fällig |
| rot „überfällig seit …“ | Ablesung ist überfällig, sie steht auch im Arbeitsvorrat |
| „ohne Ableseintervall“ / „noch keine Ablesung“ | keine Fälligkeit hinterlegt |
| **Jahresziel überschritten** | die Prognose liegt über dem Ziel aus den Stammdaten |

Die Liste zeigt dieselben Werte in Spalten: **Zähler**, **Standort**, **Status**, **Letzter Stand**, **am**, **Verbrauch lfd. Jahr**, **Prognose**, **ggü. Vorjahr**, **Kosten-Prognose**, **12 Monate**.

## Am Zähler ablesen

![Erfassung auf dem Handy: Aus dem Foto sind Zählernummer und Stand gelesen, der Zähler ist gewählt und der Stand eingetragen (Testdaten)](bilder/zaehler-handy.png)

1. Scanne den QR-Code am Zähler mit dem Handy. Die Erfassung öffnet sich mit dem richtigen Zähler.
2. Mach ein Foto vom Zählwerk. Das Portal liest nach wenigen Sekunden Zählernummer und Stand und trägt den Stand ein.
   Vergleiche ihn mit dem Zählwerk. Ohne Foto tippst du den Stand ein.
3. Tippe **Zählerstand sichern**. Oben erscheint die Bestätigung mit **Weiter: <nächster Zähler>** – so geht der Rundgang
   weiter. **Nächster Zähler** unter dem Formular überspringt einen Zähler, **Alle Zähler** führt zur Übersicht.

Das Feld *Stand* öffnet am Handy die Zahlentastatur mit Komma. Dieselbe Erfassung gibt es in der Vermietung (App **Zähler**).

Ohne QR-Code klickst du **Zählerstand erfassen** oder öffnest den Zähler und erfasst dort. Für einen Rundgang auf Papier gibt es den **Ablesebogen**.

### Zählernummer und Stand aus dem Foto

Ohne QR-Code reicht das Foto: Steht die Zählernummer in den Stammdaten, wählt das Portal den passenden Zähler selbst aus.

![Hinweis bei einem Foto vom falschen Zähler, mit Knopf zum Wechseln (Testdaten)](bilder/zaehler-foto-falsch.png)

| Hinweis | Was du tust |
| --- | --- |
| „Gelesener Stand: … Bitte vergleiche ihn mit dem Zählwerk.“ | Ziffern vergleichen, dann sichern |
| „… aber unsicher. Bitte prüfe jede Ziffer.“ | Eine Ziffer war schlecht zu lesen oder der Stand passt nicht zum vorigen. Korrigieren oder neues Foto |
| „Das Foto zeigt die Zählernummer … Sie gehört zu …“ | Du stehst an einem anderen Zähler als gewählt. **Zu … wechseln** oder neues Foto |
| „Die Anzeige zeigt gerade die Einspeisung (Kennzahl 2.8.0) …“ | Warten, bis links **1.8.0** steht (Bezug), dann neues Foto |
| „Den Stand konnte das Portal nicht lesen.“ | Stand eintippen oder neues Foto |

![Hinweis bei einem Foto, auf dem der digitale Zähler gerade die Einspeisung zeigt (Testdaten)](bilder/zaehler-foto-einspeisung.png)

Digitale Zweirichtungszähler wechseln alle paar Sekunden zwischen Bezug (1.8.0) und Einspeisung (2.8.0). Hast du für die Einspeisung einen eigenen Zähler angelegt, muss „Einspeisung“ in seiner Bezeichnung stehen; dann trägt das Portal den Wert dort ein. Wähle diesen Zähler vor dem Foto aus.

So gelingt das Foto: gerade von vorn, ohne Blitz und Spiegelung, Zählwerk und Zählernummer groß im Bild. Was du selbst eingetippt hast, überschreibt das Foto nicht. Gelesen wird auf dem Portal-Server; das Foto geht an keinen fremden Dienst und kostet nichts. Gespeichert wird erst mit **Sichern**.

### Mehrere Fotos auf einmal

Nach einem Rundgang musst du nicht jeden Zähler einzeln öffnen. Im Reiter **Übersicht** liegt oben das Feld **Zählerfotos**.

![Zählerfotos: drei Fotos sind gelesen und über die Zählernummer zugeordnet (Testdaten)](bilder/zaehler-fotos-sammeln.png)

1. Zieh alle Fotos in das Feld oder klick darauf (am Handy: aus der Fotomediathek, bis zu 40 Stück).
2. Das Portal liest sie nacheinander, je Foto etwa 3 bis 9 Sekunden, und ordnet jedes über die Zählernummer zu.
3. Vergleiche die Stände mit den Fotos; ein Klick auf ein Foto zeigt es groß. Dann **Stände sichern**.

| Anzeige | Bedeutung |
| --- | --- |
| **bereit** | Zähler und Stand sind klar, wird mit **Stände sichern** übernommen |
| **bitte prüfen** | unsicher gelesen, andere Zählernummer oder ungewöhnlicher Verbrauch; nach dem Vergleich **Stimmt so** anhaken oder korrigieren |
| **Angabe fehlt** | Zähler wählen oder Stand eintippen |
| **so nicht möglich** | z. B. Stand kleiner als der vorige oder an dem Tag schon erfasst |

Das Datum ist der Aufnahmetag des Fotos. Fehlt er, gilt heute; du kannst es ändern. Bis zum Sichern liegen die Fotos nur in deinem Browser. Lädst du die Seite neu, sind sie weg.

### Der Dialog Zählerstand erfassen

| Feld | Inhalt |
| --- | --- |
| **Zähler** | welcher Zähler (vorbelegt, wenn du vom Zähler kommst) |
| **Datum** | Tag der Ablesung, nicht in der Zukunft |
| **Art** | **Ablesung**, **Schätzung**, **Zählerwechsel: Ausbau (Endstand alt)** oder **Zählerwechsel: Einbau (Anfangsstand neu)** |
| Stand | nur Ziffern und ein Komma, z. B. 12345,6 |
| **Foto vom Zählwerk** | optional; daraus liest das Portal Zählernummer und Stand (siehe oben), hilft bei Rückfragen, wird vor dem Hochladen verkleinert; **Foto entfernen** |
| **Notiz** | optional, z. B. „Zähler schwer zugänglich“ |

Beim **Sichern** prüft das Portal den Stand („Wird geprüft …“). Ist der Verbrauch seit der letzten Ablesung ungewöhnlich hoch, erscheint **Zählerstand prüfen** mit dem Grund; mit **Trotzdem sichern** übernimmst du ihn, mit **Abbrechen** korrigierst du.

## Detailseite eines Zählers

Knöpfe: **Zählerstand erfassen**, **QR-Code** (zum Ausdrucken und Aufkleben) und **Stammdaten ändern** (nur Verwalter).

![Detailseite eines Zählers: Kopf mit Fälligkeit und Versorgungsvertrag, Kennzahlen und Hochrechnung (Testdaten)](bilder/zaehler-detail.png)

| Bereich | Inhalt |
| --- | --- |
| **Versorgungsvertrag** | laufender Anbieter mit Tarif; ein Klick öffnet den Reiter **Verträge**. Darunter steht, wenn du wegen einer Preiserhöhung oder Frist handeln solltest |
| **Kennzahlen** | **Letzte Ablesung**, **Nächste Ablesung fällig**, **Ø Verbrauch je Tag**, **Laufendes Jahr**, **Vorjahr**, **Prognose Jahr**, **Kosten-Prognose Jahr**, **Jahresziel** (mit Warnung „Jahresziel wird voraussichtlich überschritten“) |
| **Hochrechnung <Jahr>** | Verbrauch je Monat und was bis zum Jahresende zu erwarten ist, siehe unten |
| **Zählerstand-Verlauf** | Stände über die Zeit (ab zwei Ablesungen) |
| Verbrauch je Monat | die letzten 24 Monate; geschätzte Monate sind schraffiert |
| **Jahresvergleich** | Verbrauch der Jahre nebeneinander |
| **Ablesungen** | alle Stände des Zählers mit **Datum**, **Art**, **Erfasst von**, **Foto** (Kamera-Symbol öffnet das Foto) und **Notiz**; Stift-Symbol **Ändern**, Papierkorb **Löschen** (mit Rückfrage und Grund) |

### Hochrechnung bis zum Jahresende

Volle Balken sind Verbrauch laut Ablesungen. **Schraffierte Balken** sind hochgerechnet: der Rest des laufenden Monats und die kommenden Monate.

![Hochrechnung: volle Balken bis August, schraffierte Balken von September bis Dezember, dazu errechnete Kurve, Vorjahr und Plan (Testdaten)](bilder/zaehler-hochrechnung.png)

| Anzeige | Bedeutung |
| --- | --- |
| **errechnete Kurve** | was nach dem Vorjahr (sonst nach dem Plan) zu erwarten war, nach Jahreszeit verteilt |
| **aktualisierte Schätzung** | zuschaltbar: die Kurve, angepasst an den bisherigen Verbrauch |
| Ampel neben der Überschrift | ob der Plan (Jahresverbrauch im Vertrag, sonst das **Jahresziel**) voraussichtlich eingehalten wird |
| **je Monat** / **aufgelaufen** | einzelne Monate oder Summe seit Januar |

Das Portal kennt den üblichen Jahresverlauf: Gas braucht im Winter mehr, Strom etwas mehr. Je mehr vollständige Jahre du erfasst hast, desto stärker zählt dein eigener Verlauf. Mit nur einer Ablesung gibt es noch keine Hochrechnung.

## Auswertung

Filter: **Zähler** (mehrere wählbar), **Von (Monat)**, **Bis (Monat)**, **Raster** (**Monat** oder **Jahr**), **Wert** (**Verbrauch** oder **Kosten**) und **CSV-Export** der gewählten Zähler im Zeitraum.

![Auswertung mehrerer Zähler: Verbrauch je Monat als Säulen und Tabelle mit Summe (Testdaten)](bilder/zaehler-auswertung.png)

Je Einheit erscheint ein Säulendiagramm und darunter eine Tabelle mit einer Spalte je Zähler und der **Summe**. Messen die Zähler in verschiedenen Einheiten (kWh, m³), gibt es je Einheit ein Diagramm – zum Vergleich über alle Zähler wählst du **Kosten**. Die Kosten kommen aus dem **Versorgungsvertrag** des Zählers, für Tage ohne Vertrag aus den Preisen der Stammdaten. Ohne beides werden keine Kosten berechnet. Diagramme lassen sich in eine Präsentation übernehmen.

## Verträge

Je Zähler ein Vertrag mit dem Versorger. Oben wählst du das **Jahr**, darunter steht je Zähler eine Karte. Sehen kannst du den Reiter mit dem Recht *Versorgungsverträge der Zähler ansehen*.

![Reiter Verträge: Kacheln mit Verbrauch, Preis, Hochrechnung und Kündigungsfrist, Hinweise, Zeitstrahl, Vertragsliste, Tarifvergleich und Trend mit schraffierten Balken (Testdaten)](bilder/zaehler-vertraege.png)

| Auf der Karte | Bedeutung |
| --- | --- |
| **Verbrauch letzte 12 Monate** | aus den Ablesungen, Grundlage für den Tarifvergleich |
| **Aktueller Preis** | heute gültiger Arbeitspreis, Grundpreis und Abschlag |
| **Hochrechnung <Jahr>** | erwartete Kosten und ob eine Nachzahlung oder ein Guthaben zu erwarten ist |
| **Kündbar bis** | bis dahin muss die Kündigung beim Anbieter sein |
| **Verbrauch gegen Plan** | Prognose gegen den geplanten Jahresverbrauch; Warnung ab 10 % darüber |
| Ampel | grün **Fristen ok**, gelb = Frist in den nächsten acht Wochen, rot **Handeln** = Preiserhöhung oder Ende erreicht |
| Zeitstrahl | Verträge der letzten Jahre, rote Linie = heute, gestrichelt = Preisänderung |
| **Tarifvergleich** | laufender Vertrag gegen erfasste Angebote, im ersten Jahr mit Bonus und in den Folgejahren |
| **Trend <Jahr>** | Verbrauch je Monat mit schraffierten Balken für die Hochrechnung |

Solange ein Vertrag läuft, rechnen auch Übersicht, Detailseite und Auswertung mit seinen Preisen. **Gebucht wird dadurch nichts**; Rechnungen und Abschläge bleiben in der Buchhaltung.

Bei **Gas** zählt der Zähler m³, der Preis gilt je kWh. Trage dafür in den Stammdaten den Faktor ein (Brennwert × Zustandszahl von der Gasrechnung) und als Verbrauchseinheit kWh. Fehlt das, erscheint ein Hinweis auf der Karte. Wasser rechnet in €/m³.

### Ein Vertrag im Detail

Ein Klick auf die Zeile oder den Balken im Zeitstrahl öffnet den Vertrag.

![Vertrag im Detail: Laufzeit, Online-Zugang, Hinweise, Kosten des Jahres, Preise ab Stichtag und Anlagen (Testdaten)](bilder/zaehler-vertrag-detail.png)

Hier stehen Laufzeit und Kündigungsfrist, der **Online-Zugang** zum Kundenportal, die Kosten des Jahres, alle **Preise** mit ihrem Stichtag und die **Anlagen**. Das Passwort ist verdeckt. Zeigen oder kopieren kann es nur, wer Verträge pflegen darf.

### Vertrag anlegen oder ändern

![Vertrag ändern: Zähler, Anbieter, Laufzeit, Abschlag, Plan, Online-Zugang und Anlagen (Testdaten)](bilder/zaehler-vertrag-aendern.png)

Am schnellsten geht es mit dem Dokument: Ziehe die Auftrags- oder Vertragsbestätigung als PDF auf die Karte des Zählers. Anbieter, Preise, Laufzeit und Nummern sind dann vorbelegt. Vergleiche sie mit dem Dokument und klicke **Sichern**. Gelesen wird auf dem Portal-Server, ohne KI und ohne Kosten.

## Ablesungen

Alle Stände aller Zähler, mit Filter **Zähler**. Spalten: **Datum**, **Zähler**, **Stand**, **Art**, **Verbrauch seit vorher**, **Notiz**, **Erfasst von**, **Foto**. Die Art ist farbig markiert (Schätzung gelb, Zählerwechsel blau). Je Zeile **Ändern** (Stift) und **Löschen** (Papierkorb, mit Rückfrage und Grund).

![Reiter Ablesungen: alle Stände mit Verbrauch seit vorher, Ändern und Löschen je Zeile (Testdaten)](bilder/zaehler-ablesungen.png)

## Stammdaten

Nur wer die Instandhaltung verwaltet. **Zähler anlegen** bzw. Klick auf eine Zeile:

![Reiter Stammdaten: Zähler mit Medium, Einheit, Faktor, Intervall, Preisen, Jahresziel und Status (Testdaten)](bilder/zaehler-stammdaten.png)

| Feld | Inhalt |
| --- | --- |
| **Bezeichnung** | z. B. „Strom Clubhaus“ |
| **Medium** | Strom, Gas, Wasser, Wärme, PV-Erzeugung, Heizöl oder Sonstiges |
| **Standort** | z. B. „Clubhaus Keller“ |
| **Zählernummer (Gerät)** | Nummer auf dem Typenschild; das Kamera-Symbol liest sie vom Foto. Damit erkennt das Portal den Zähler später am Foto |
| **Einheit (Ablesung)**, **Verbrauchseinheit**, **Faktor** | z. B. Gas: abgelesen in m³, Verbrauch in kWh mit Faktor |
| **Vorkommastellen des Zählwerks** | damit das Portal einen Überlauf (999999 → 000000) erkennt |
| **Ableseintervall (Tage)** | z. B. 30; daraus die Fälligkeit |
| **Arbeitspreis**, **Grundpreis (€ je Monat, brutto)** | für Kosten und Kosten-Prognose, solange kein Versorgungsvertrag gilt |
| **Jahresziel** | Verbrauch je Kalenderjahr; Überschreiten wird gewarnt |
| **Aktiv (wird abgelesen)** | inaktive Zähler fallen aus Ablesebogen und Fälligkeit |
| **Notiz** | freier Text |

Die Liste zeigt **Nummer**, **Bezeichnung**, **Medium**, **Standort**, **Einheit**, **Faktor**, **Intervall**, **Preise**, **Jahresziel** und **Status**. Je Zeile **Ändern** und **Löschen** (mit Rückfrage und Grund). Ein Zähler mit Ablesungen oder Verträgen lässt sich nicht löschen; setze ihn auf inaktiv.

## Stände aus einer CSV-Datei übernehmen

![CSV-Import nach Prüfen: zwei Zeilen in Ordnung, zwei mit Fehler, darunter Zählerstände übernehmen (Testdaten)](bilder/zaehler-import.png)

1. Klicke das Import-Symbol und **Datei wählen**.
2. Die Datei braucht die Spalten **Zähler** (Nummer wie Z0001, Gerätenummer oder Bezeichnung), **Datum** (TT.MM.JJJJ), **Stand** (Komma als Dezimalzeichen) und optional **Art** und **Notiz**, getrennt durch Semikolon.
3. **Prüfen** zeigt je **Zeile** Zähler, Datum, Stand, Art und das Ergebnis der **Prüfung**.
4. **n Zählerstände übernehmen** übernimmt die fehlerfreien Zeilen; Zeilen mit Fehler werden ausgelassen, Warnungen gelten als bestätigt. **Zurück** führt zur Dateiauswahl.

## Funktionen im Einzelnen

Jede Funktion mit Weg, Berechtigung und Folge. **Wer darf** nennt die übliche Rolle; maßgeblich sind die Rechte *Zählerstände ansehen …*, *Zählerstände erfassen …*, *Zähler pflegen …* und *Versorgungsverträge der Zähler …* unter **Administration → Rollen**. Änderungen stehen in den Änderungsbelegen.

![Dialog „Zählerstand erfassen“ mit Zähler, Datum, Stand, Art, Notiz und Foto (Testdaten)](bilder/zaehler-erfassen.png)

### Zählerstand erfassen
- **So geht es:** **Zählerstand erfassen** (oder QR-Code am Zähler) → Foto (füllt Zähler und Stand) oder von Hand Zähler, Datum, Art, Stand, Notiz → **Sichern**; bei Warnung **Trotzdem sichern**.
- **Wer darf:** Platzwart, Helfer mit dem Erfassungsrecht.
- **Danach:** Verbrauch, Prognose und Fälligkeit werden neu gerechnet; eine überfällige Ablesung verschwindet aus dem Arbeitsvorrat.

### Zählernummer und Stand aus dem Foto lesen
- **So geht es:** beim Erfassen **Foto aufnehmen / wählen** → Vorschlag vergleichen → **Sichern**. Für die Stammdaten: Kamera-Symbol neben **Zählernummer (Gerät)**.
- **Wer darf:** wie Erfassen; in den Stammdaten Verwalter mit *Zähler pflegen*.
- **Danach:** Zähler und Stand sind vorgeschlagen, gespeichert ist noch nichts.

### Mehrere Zählerfotos auf einmal sichern
- **So geht es:** Reiter **Übersicht** → Fotos in das Feld **Zählerfotos** ziehen → Stände vergleichen → **Stände sichern**.
- **Wer darf:** wie Erfassen; eine fehlende Zählernummer hinterlegt das Portal nur bei Verwaltern mit *Zähler pflegen*.
- **Danach:** Je Foto ist ein Stand mit Foto gespeichert. Was noch eine Angabe braucht, bleibt in der Liste.

### Zählerstand ändern / löschen
- **So geht es:** Detailseite oder Reiter **Ablesungen** → Menü **Ändern** bzw. **Löschen** (mit Grund).
- **Wer darf:** wie Erfassen.
- **Danach:** Verbrauch und Diagramme werden neu gerechnet; der Grund steht im Änderungsbeleg.

### Stände aus CSV übernehmen
- **So geht es:** Import-Symbol → **Datei wählen** → **Prüfen** → **n Zählerstände übernehmen** (**Zurück** zur Datei).
- **Wer darf:** wie Erfassen; nur, solange die Funktion eingeschaltet ist.
- **Danach:** Fehlerfreie Zeilen sind gespeichert, Zeilen mit Fehler ausgelassen.

### Ablesebogen / CSV-Export / Foto ansehen
- **So geht es:** **Ablesebogen**, **CSV-Export** (auch in der Auswertung), Kamera-Symbol.
- **Wer darf:** alle mit Leserecht.
- **Danach:** nur Ausgabe; nichts wird geändert.

### QR-Code drucken
- **So geht es:** Detailseite **QR-Code** oder Stammdaten-Menü **QR-Code für den Zähler** → **Drucken**.
- **Wer darf:** mit Leserecht.
- **Danach:** Aufkleber, der direkt die Erfassung dieses Zählers öffnet.

### Zähler anlegen / ändern
- **So geht es:** Reiter **Stammdaten** → **Zähler anlegen** bzw. Menü **Ändern** → Angaben → **Sichern**.
- **Wer darf:** Verwalter mit *Zähler pflegen*.
- **Danach:** Faktor, Preise und Jahresziel wirken sofort auf Verbrauch, Kosten und Warnungen, auch rückwirkend in den Auswertungen.

### Versorgungsvertrag anlegen / ändern
- **So geht es:** Reiter **Verträge** → **Vertrag anlegen** (oder **Vertrag** auf der Karte) → Zähler, Anbieter, Lieferbeginn, Preise, Laufzeit → **Sichern**. Ändern: Vertrag anklicken → **Ändern**.
- **Wer darf:** wer Zähler pflegt, mit *Versorgungsverträge der Zähler pflegen*.
- **Danach:** Kosten, Prognose und Fristen rechnen mit dem Vertrag. Läuft schon ein Vertrag, fragt das Portal, ob er am Vortag endet.

### Preisänderung erfassen
- **So geht es:** Vertrag anklicken → **Neuer Preis ab Stichtag** → **Gültig ab**, Arbeitspreis, Grundpreis, Abschlag → **Preis sichern**. Stift ändert, Papierkorb löscht einen Preis.
- **Wer darf:** wie Vertrag anlegen.
- **Danach:** Bis zum Stichtag gilt der alte Preis. Liegt eine Erhöhung in der Zukunft, zeigt das Portal das Sonderkündigungsrecht.

### Folgevertrag anlegen
- **So geht es:** auf der Karte **Folgevertrag**, oder im Angebot **Als Folgevertrag abschließen** → Angaben prüfen → **Sichern**.
- **Wer darf:** wie Vertrag anlegen.
- **Danach:** Der laufende Vertrag endet am Vortag, der neue wird am Startdatum von selbst der laufende. Gekündigt wird dadurch nicht; meist übernimmt das der neue Anbieter.

### Angebot erfassen und Tarife vergleichen
- **So geht es:** auf der Karte **Angebot** → Anbieter, Preise, Bonus → **Sichern**. Angebote mit Vorkasse blendest du mit **Angebote mit Vorkasse zeigen** ein.
- **Wer darf:** wie Vertrag anlegen.
- **Danach:** Der Tarifvergleich zeigt die Jahreskosten bei deinem Verbrauch und den Unterschied zum laufenden Vertrag.

### Vertragsdokument ablegen
- **So geht es:** Datei auf die Seite, die Karte oder in **Anlagen** ziehen (auch Strg+V oder **Scannen**), oder **Link verknüpfen** / **Paperless-Dokument verknüpfen**.
- **Wer darf:** wie Vertrag anlegen.
- **Danach:** Die Datei liegt in Paperless. Passt der Anbieter zum laufenden Vertrag, landet sie dort; sonst öffnet sich ein neuer Vertrag mit vorbelegten Angaben.

### Online-Zugang ansehen
- **So geht es:** Vertrag anklicken → **Online-Zugang** → Auge zeigt, Kopier-Symbol kopiert das Passwort.
- **Wer darf:** nur wer Verträge pflegt; andere sehen „hinterlegt“.
- **Danach:** nichts wird geändert. In den Änderungsbelegen ist das Passwort unkenntlich.

### Versorgungsvertrag löschen
- **So geht es:** Vertrag anklicken → **Löschen** → Grund → **Löschen**.
- **Wer darf:** wie Vertrag anlegen.
- **Danach:** Vertrag und Preise sind weg, die Dokumente bleiben in Paperless. Einem beendeten Vertrag gibst du besser ein **Ende**, damit frühere Jahre weiter richtig rechnen.

### Deaktivieren / Wieder aktivieren
- **So geht es:** Stammdaten-Menü **Deaktivieren** bzw. **Wieder aktivieren**.
- **Wer darf:** wie Zähler anlegen.
- **Danach:** Inaktive Zähler fallen aus Ablesebogen, Fälligkeit und Arbeitsvorrat; ihre Ablesungen bleiben.

### Zähler löschen
- **So geht es:** Stammdaten-Menü **Löschen** → Grund → **Löschen**.
- **Wer darf:** wie Zähler anlegen; nur Zähler ohne Ablesungen und ohne Verträge (sonst deaktivieren).
- **Danach:** Der Zähler ist entfernt.

## Gut zu wissen

- Ist ein Stand kleiner als der letzte oder liegt das Datum in der Zukunft, lässt sich nicht sichern.
- Wird ein Zähler getauscht, erfasst du den Endstand des alten als **Ausbau** und den Anfangsstand des neuen als **Einbau**. Der Verbrauch läuft dann korrekt weiter.
- Monate, deren Verbrauch auf einer Schätzung beruht, sind in den Diagrammen schraffiert.
- Überfällige Ablesungen stehen im Arbeitsvorrat, ebenso Kündigungsfristen in den nächsten acht Wochen, Preiserhöhungen, ein Zähler ohne Folgevertrag und die Ablesung zum Vertragswechsel.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Der Zähler ist übergelaufen, zum Beispiel von 999999 auf 000000. | Das erkennt das Portal anhand der Vorkommastellen des Zählwerks. Trag den Stand einfach ein. |
| Der QR-Code öffnet die Anmeldung. | Melde dich an. Danach geht es mit dem Zähler weiter. |
| „Der Zähler aus dem QR-Code ist nicht (mehr) vorhanden“. | Wähle den Zähler unten aus und lass den QR-Code neu drucken. |
| Der Stand aus dem Foto ist falsch. | Korrigiere ihn im Feld. Bei Anzeigen mit Strichziffern und bei Ziffern, die gerade weiterrollen, passiert das am ehesten. |
| Das Foto wählt keinen Zähler aus. | In den Stammdaten fehlt die Zählernummer, oder sie ist auf dem Foto nicht zu lesen. |
| Keine Kosten sichtbar. | Der Zähler hat weder einen Versorgungsvertrag noch Preise in den Stammdaten. |
| Keine schraffierten Balken. | Es braucht zwei Ablesungen und entweder einige Monate aus dem Vorjahr oder einen geplanten Jahresverbrauch im Vertrag. |
