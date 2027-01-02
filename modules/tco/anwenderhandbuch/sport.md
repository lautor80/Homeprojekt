---
titel: Spielerdaten, Bestandsmeldung und Anmeldematrix
teil: 4
reihenfolge: 100
apps: /tco/spielerdaten, /tco/lsvs, /tco/anmeldematrix
fuer: Sportwart
stand: 2026-12-27
---
Drei Apps für den Sportwart: **Spielerdaten (nuLiga)** gleicht ID-Nummer und Leistungsklasse mit der Verbandsliste ab und entfernt Ausgetretene einmal im Jahr aus nuLiga, die **LSVS-Bestandsmeldung** erzeugt die jährliche Mitgliedermeldung an den Landessportverband, und die **Anmeldematrix** wertet die Mannschaftsmeldung aus.

Du findest sie im Menü unter **Sport**.

![Spielerdaten (nuLiga): Abgleich von ID-Nr. und Leistungsklasse](bilder/spielerdaten.png)

## Spielerdaten (nuLiga)

Oben wählst du die Sicht: **ID-Nr. und LK** oder **Austritte (Januar)**.

![Dialog „Importieren“: Mitgliederdaten aus nuLiga als CSV ablegen oder direkt per Browser-Skript holen](bilder/spielerdaten-import.png)

### ID-Nr. und LK

Die Mitglieder stehen in den Reitern **Alle**, **Mit ID-Nr.**, **Ohne ID-Nr.** und **Für Meldung irrelevant** (z. B. Passive). Suche nach Name, Vorname oder ID-Nr.; **Aktualisieren** lädt neu. Markierte Mitglieder kennzeichnest du mit **Für Meldung irrelevant** bzw. **Kennzeichen entfernen**.

**Abgleich mit nuLiga**:

1. In nuLiga unter **Mitglieder** auf **Download Mitgliederdaten (Excel, csv)** klicken und die Datei speichern.
2. **Importieren** und die Datei ablegen – oder mit dem Browser-Skript **Aus nuLiga holen**: Das Skript löst in nuLiga den Download aus und schickt die Datei direkt ans Portal (einmalig **Browser-Skript installieren**).
3. Die **Vorschau** zeigt je Mitglied den Treffer: sicher, Prüffall (abweichendes Geburtsdatum, ähnlicher Name) oder kein Treffer. Prüffälle übernimmst du nur nach Anhaken; ohne Treffer ordnest du von Hand zu.
4. Übernimm die Auswahl. ID-Nr. und LK werden gespeichert, die Liste gilt als Stand für die Austritte.

### Austritte (Januar)

Einmal im Jahr (1.12. bis 15.3.) entfernst du die ausgetretenen Mitglieder aus nuLiga.

1. Unter **Kandidaten** stehen alle Ausgetretenen mit Status: **bereit**, **ohne ID-Nr.**, **gemeldet – bleibt** (steht noch in einer Mannschaftsmeldung), **außerhalb 1.12.–15.3.**, **nicht mehr in nuLiga**.
2. **Meldelisten prüfen** gleicht mit den Mannschaftsmeldungen ab.
3. **Freigegebene für nuLiga kopieren**, dann in nuLiga im Vereinsbereich unten rechts **Austrittslauf starten** (Browser-Skript).
4. Das **Protokoll (letzte 13 Monate)** zeigt das Ergebnis je Person: in nuLiga gelöscht, nur vorgemerkt (nuLiga sieht noch eine Spielberechtigung), gemeldet, nicht gefunden, Fehler. **Als erledigt markieren** für Personen, die du von Hand entfernt hast; zurücksetzen macht sie wieder zum Kandidaten.

**So geht's** erklärt den Ablauf Schritt für Schritt.

#### Wenn der Austrittslauf anhält

**„Knopf ‚Mitglieder anzeigen‘ nicht gefunden“** oder **„nuLiga zeigt die Mitgliederliste nicht“**: In nuLiga ist noch die zuletzt bearbeitete Person geöffnet.

1. Klicke in nuLiga oben auf **Mitglieder**. Es erscheint die Seite der Person.
2. Klicke auf dieser Seite unten auf **Abbrechen**. Es wird nichts geändert, danach erscheint die Liste „Vereinsmitglieder“. Nimm nicht das **Abbrechen** im orangen Kasten, das beendet den ganzen Lauf.
3. Klicke im orangen Kasten unten rechts auf **Fortsetzen**. Der Lauf macht mit der angezeigten Person weiter.

Ab Skript-Version 3 erledigt das Skript das selbst. Die Version steht in Tampermonkey. Bei einer älteren klickst du unter **So geht's** einmal auf **Browser-Skript installieren** und lädst die nuLiga-Seite neu.

**„nuLiga hat die Sitzung verworfen“** oder **„nuLiga antwortet nicht“**: Lade die nuLiga-Seite neu, melde dich bei Bedarf neu an und klicke auf **Fortsetzen**.

**Versehentlich abgebrochen**: Im Portal erneut **Meldelisten prüfen**, **Freigegebene für nuLiga kopieren** und den Lauf neu starten. Bereits Gelöschte sind nicht mehr dabei.

## LSVS-Bestandsmeldung

![LSVS-Bestandsmeldung: Stichtag, Summen und Übersicht je Jahrgang und Geschlecht vor dem Erzeugen der Datei](bilder/lsvs.png)

1. Wähle den **Stichtag**, meist der 1. Januar.
2. **1. Übersicht prüfen**: Mitglieder je **Jahrgang** mit **männlich**, **weiblich**, **divers** und **gesamt**. Mitglieder ohne Geburtsdatum oder Geschlecht stehen gesondert, mit Absprung zum Mitglied. **Voransicht** zeigt den Ausdruck.
3. **2. Bestätigen und Datei erzeugen**: Bestätigung anhaken und **Lauf erzeugen**.

Das Portal erzeugt die Austauschdatei (XML) für das LSVSnet und legt den Ausdruck in Paperless ab. Die Tabelle der Läufe zeigt **Lauf**, **Stichtag**, **Erzeugt**, **Mitglieder**, **m / w / d**, **nicht gemeldet**, **Paperless** **Bestätigung** und unter **Dateien** **XML** und PDF. Unter der Tabelle steht der Rahmen **Bestätigung des LSVS**: Zieh die Bestätigung, die du nach dem Hochladen im LSVSnet bekommst, hinein (oder klicken, Strg+V, **Scannen**). Sie geht nach Paperless und hängt am Lauf; bei mehreren Läufen wählst du den Lauf über **Dokumente zu** oder die Büroklammer in der Zeile. Liegt genau ein Dokument am Lauf, öffnet die Büroklammer es direkt. In den Einstellungen stehen **Fachverbandscode Tennis** und **Software-Schlüssel**.

### Im LSVSnet melden

Das Hochladen und Versenden machst du selbst im LSVSnet (lsvs-net.intelliverband.de) unter **Bestandserhebung → Bestandsmeldung**. Die App zeigt die Schritte unter **3. Im LSVSnet melden** samt den Vergleichszahlen. **Weiter** und **Zurück** speichern den jeweiligen Schritt.

| Schritt im LSVSnet | Was du tust |
| --- | --- |
| 1 Vereinsdaten | Gründungsdatum, Register, Gemeinnützigkeit (Bescheid gültig bis), Adresse und Kontakt prüfen, bei Bedarf berichtigen. |
| 2 Funktionärsdaten | Prüfen, ob der Vorstand noch stimmt. Neue Funktionäre über das Plus, Änderungen über den Stift. |
| 3 Jahrgangsauswahl | Unten bei **Bestandsdaten einlesen** die **XML**-Datei des Laufs hochladen. Das setzt Jahrgänge und Zahlen und überschreibt bisher Eingegebenes. |
| 4 A-Meldung | Alle Mitglieder je Jahrgang: **Total**, **M** und **W** mit dem Portal vergleichen. |
| 5 Fachverbandsauswahl | Nur **Tennis** ist markiert. |
| 6 B-Meldung | Fachverband Tennis, gleiche Zahlen wie in der A-Meldung. |
| 7 Bestandsmeldung versenden | Sportart Tennis, Einverständnis zur Vereinssuche, Ansprechpartner mit Telefon und E-Mail; **Gelesen** und die Richtigkeit anhaken, dann **Versenden**. |
| 8 Ausdrucken | Ausdruck der versendeten Meldung sichern und im Portal im Reiter **Läufe** unter **Bestätigung des LSVS** ablegen. |

> Nach **Versenden** lässt sich die Meldung nicht mehr ändern. **Übernahme Vorjahr** in Schritt 3 verwirft alle eingegebenen Zahlen – nicht benutzen, wenn du die Datei aus dem Portal hochlädst.

## Anmeldematrix

![Anmeldematrix (erfundene Namen)](bilder/anmeldematrix.png)

Hier legst du je Saison die Abfrage für die [Mannschaftsmeldung](kapitel:tco-mannschaftsmeldung) an und wertest sie aus.

1. **Neue Abfrage**: **Titel**, **Saison**, **Altersklassen des Jahres**, **Rückmeldung bis**, **Status** (**Entwurf** – für Mitglieder unsichtbar, **offen**, **geschlossen**), **Hinweis an die Mitglieder** und die **Mannschaften (Altersklassen)** aus den Mitgliedergruppen. Jede Person sieht nur die, für die sie infrage kommt.
2. Setze den Status auf **offen**. Die Mitglieder geben ihre Teilnahme an.
3. Die Matrix zeigt je **Name** und Mannschaft 1 = fest, 2 = Ersatz, 3 = nicht, dazu **Bemerkung** und Summen. Angaben auf Papier trägst du hier selbst nach. Suche nach Name.

Weitere Knöpfe: **Bearbeiten**, **CSV** (Matrix für Excel), Abfrage löschen.

```ablauf
Sportwart: Abfrage öffnen
Mitglied: Teilnahme angeben
Sportwart: Matrix auswerten
Sportwart: In nuLiga melden
```

## Funktionen im Einzelnen

Jede Funktion mit Weg, Berechtigung und Folge. **Wer darf** nennt die übliche Rolle; maßgeblich sind die Rechte, die der Vorstand unter **Administration → Rollen** vergibt.

![Sicht „Austritte (Januar)“: Kandidaten für das Entfernen in nuLiga, Meldelisten prüfen, Freigegebene kopieren, Als erledigt markieren (Beispiel mit erfundenen Namen und Daten)](bilder/spielerdaten-austritte.png)

### nuLiga-Abgleich (Importieren)
- **So geht es:** Spielerdaten → **Importieren** → Datei ablegen oder **Aus nuLiga holen** (Browser-Skript; **Nicht mehr warten** bricht ab) → Vorschau, Prüffälle anhaken → **n übernehmen** bzw. **Nur Liste speichern**.
- **Wer darf:** Sportwart mit *nuLiga-Mitgliederdaten ablegen und ID-Nr./LK in die Mitglieder übernehmen*.
- **Danach:** ID-Nr. und LK stehen im Mitgliederstamm (auch für Spielpartner und Mannschaftsmeldung). Die Liste gilt als Stand für die Austritte.

### Meldelisten prüfen
- **So geht es:** Sicht **Austritte (Januar)** → **Meldelisten prüfen**.
- **Wer darf:** Sportwart mit *Austritte ausführen*.
- **Danach:** Das Portal liest die namentlichen Mannschaftsmeldungen aus nuLiga. Wer dort noch gemeldet ist, bekommt „gemeldet – bleibt“ und wird nicht freigegeben. Erst nach der Prüfung lassen sich Kandidaten auswählen.

### Austritte freigeben und in nuLiga entfernen
- **So geht es:** Kandidaten anhaken → **Freigegebene für nuLiga kopieren** → in nuLiga **Austrittslauf starten** (vorher einmal **Browser-Skript installieren**).
- **Wer darf:** wie Meldelisten prüfen; nur vom 1.12. bis 15.3.
- **Danach:** Das Skript löscht die Spiellizenz bzw. die Mitgliedschaft in nuLiga und meldet je Person das Ergebnis ins **Protokoll**.

### Als erledigt markieren / zurücksetzen
- **So geht es:** Kandidaten anhaken → **Als erledigt markieren**; im Protokoll Symbol **Ergebnis zurücksetzen – wieder Kandidat**.
- **Wer darf:** wie Meldelisten prüfen.
- **Danach:** „von Hand erledigt“ bzw. die Person ist wieder Kandidat.

### LSVS-Lauf erzeugen
- **So geht es:** LSVS-Bestandsmeldung → **Stichtag** → Übersicht prüfen, ggf. Voransicht (PDF) → Bestätigung anhaken → **Lauf erzeugen**.
- **Wer darf:** mit *LSVS-Bestandsmeldung erzeugen*.
- **Danach:** Die XML-Austauschdatei für das LSVSnet steht am Lauf zum Herunterladen (**XML**), der Ausdruck liegt in Paperless. Hochladen ins LSVSnet machst du selbst (siehe **Im LSVSnet melden**). Die Bestätigung des LSVS legst du danach im Reiter **Läufe** unter **Bestätigung des LSVS** ab.

### Läufe ansehen / Einstellungen
- **So geht es:** Tabelle der Läufe → **XML** oder PDF-Symbol; Zahnrad für die Einstellungen.
- **Wer darf:** ansehen mit *LSVS-Bestandsmeldung ansehen*, Einstellungen mit *Einstellungen der LSVS-Bestandsmeldung pflegen*.
- **Danach:** nur Anzeige bzw. Vereinsnummer, Ansprechpartner und Schlüssel für künftige Läufe.

### Neue Abfrage / Bearbeiten
- **So geht es:** Anmeldematrix → **Neue Abfrage** bzw. **Bearbeiten** → Titel, Saison, Altersklassen, Mannschaften, Rückmeldung bis, Status → **Sichern**.
- **Wer darf:** Sportwart mit *Abfragen der Mannschaftsmeldung anlegen …*.
- **Danach:** Mit Status **offen** sehen die Mitglieder die Abfrage in der [Mannschaftsmeldung](kapitel:tco-mannschaftsmeldung); **geschlossen** nimmt keine Angaben mehr an; **Entwurf** ist unsichtbar.

### Angaben für Mitglieder eintragen
- **So geht es:** in der Matrix beim Namen 1, 2 oder 3 und Bemerkung eintragen.
- **Wer darf:** wie Neue Abfrage.
- **Danach:** Die Angabe zählt wie die eigene Angabe des Mitglieds.

### CSV / Abfrage löschen
- **So geht es:** **CSV**; Symbol **Abfrage löschen** → **Löschen**.
- **Wer darf:** CSV alle mit *Anmeldematrix ansehen*, Löschen wie Neue Abfrage.
- **Danach:** Löschen entfernt die Abfrage mit allen Angaben der Mitglieder.

## Gut zu wissen

- Die Altersklassen richten sich nach dem Jahr der Abfrage (Stichtag 31.12.); Gruppen ohne Regel nach der Zuordnung.
- Wer noch in einer Mannschaftsmeldung steht, bleibt in nuLiga, auch wenn er ausgetreten ist.
- Geburtsdatum und Geschlecht pflegst du im [Mitgliederstamm](kapitel:tco-mitglieder).

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Ein Mitglied wird nicht gefunden. | Prüffall anhaken oder von Hand zuordnen; Schreibweise und Geburtsdatum im Stamm prüfen. |
| **Lauf erzeugen** ist grau. | Mitglieder ohne Geburtsdatum oder Geschlecht ergänzen und die Bestätigung anhaken. |
| Ein Mitglied sieht eine Mannschaft nicht. | Die Mannschaft passt nicht zu seiner Altersklasse, oder die Abfrage ist noch Entwurf. |
