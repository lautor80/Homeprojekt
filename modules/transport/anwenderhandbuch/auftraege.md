---
titel: Auftragsliste
teil: 2
reihenfolge: 10
apps: /transport/auftraege
fuer: Disposition und Buchhaltung
stand: 2026-12-31
---
Die Auftragsliste ist der Arbeitsplatz von Euroflex: Hier siehst du alle Fracht- und Holzträgeraufträge eines Jahres, legst neue an, wählst Aufträge aus und rechnest sie ab, druckst und versendest die Dokumente. Ein Klick auf eine Zeile öffnet den Auftrag.

Du findest die App im Menü unter **Euroflex → Aufträge** oder über die Kachel **Auftragsverwaltung**.

![Auftragsliste mit Filtern, orangen Marken aus dem Posteingang, grünen Zeilen „bereit“ und einem Auftrag mit vier Fahrten (Testdaten)](bilder/auftraege-liste.png)

## Die Seite auf einen Blick

| Bereich | Was du dort findest |
| --- | --- |
| Kopf | Filter **Geschäftsjahr**, **Monat**, **Fakturadatum**, **Status**, **Zahlung**, **Posteingang**, **Unternehmerrechnung**, **Rückmeldung** und **Suche**, rechts die Summen **Frachtpreis EK**, **Frachtpreis VK**, **Rechnungsbetrag** (in der Baumansicht zusätzlich **Saldo netto**) |
| Kopf rechts | Auswahl und Speichern der **Ansicht** (Variante), **Hilfe** |
| Leiste über der Tabelle | links **Aufträge (Anzahl)** und die Auswahl, rechts **Spalten**, **Ablageordner**, Umschalter **Liste / Baum**, **Neu**, **Auftrag**, **Vorschläge bestätigen**, **Einzelrechnungen**, **Sammelrechnung**, **Rechnung korrigieren**, **Rechnung entfernen**, **Zahlung**, **Drucken**, **Neu ablegen**, **Versenden…**, **E-Rechnung / Paperless** |
| Tabelle | die Aufträge, neueste oben; je Zeile Status, Beteiligte, Route, Preise, Rechnung und Abrechnung |

Welche Knöpfe und Spalten du siehst, hängt von deinen Rechten und den eingeschalteten Funktionen ab (siehe [Euroflex auf einen Blick](kapitel:transport-einstieg)).

## Aufträge finden und filtern

![Filter im Kopf der Auftragsliste und Summen rechts (Testdaten)](bilder/auftraege-filter.png)

| Filter | Wirkung |
| --- | --- |
| **Geschäftsjahr** | Jahr der Auftragsnummer; **Alle Jahre** zeigt alles |
| **Monat** | Monat, in dem der Auftrag angelegt wurde, mit der Zahl der Aufträge; **Alle Monate** zeigt das ganze Jahr. Mit **Alle Jahre** gilt der Monat in jedem Jahr |
| **Fakturadatum** | **Alle**, **Seit Vortag**, **Letzte 30 Tage**, **Letzte 3 Monate** – nur Aufträge, deren Rechnung in diesem Zeitraum erstellt wurde |
| **Status** | **Alle**, **Offen** (weder Rechnung noch ohne Rechnung abgeschlossen), **Bereit zur Rechnung** (offene Aufträge, deren Papiere geprüft und in Paperless sind, siehe unten), **Fakturiert**, **Ohne Rechnung** |
| **Zahlung** | **Alle**, **Nur angelegt**, **Abgerechnet, nicht bezahlt**, **Zahlung überfällig**, **Bezahlt** |
| **Posteingang** | **Alle** oder **Mit Vorschlag** – nur Aufträge, zu denen eine E-Mail im Posteingang sicher passt (siehe Abschnitt „Vorschläge aus dem Posteingang“); nur mit Funktion und Recht **Posteingang** |
| **Unternehmerrechnung** | **Alle**, **Fehlt noch (mehrere LKW)** oder **Alle da (mehrere LKW)** – Aufträge mit mehreren Fahrten danach, ob schon jeder Unternehmer seine Rechnung geschickt hat. Mit **Status → Alle** findest du auch fakturierte Aufträge, zu denen noch eine Rechnung fehlt |
| **Rückmeldung** | **Alle**, **Heute fällig**, **Fehlt noch** oder **Problem oder Antwort prüfen** – was die Frachtführer zum Laden und Entladen gemeldet haben, siehe Abschnitt „Rückmeldung der Frachtführer“ |
| **Suche** | Auftragsnummer, Kennzeichen, Kunde, Unternehmer, Ort der Route oder Rechnungsnummer – sofort beim Tippen; das **x** leert das Feld |

![Filter „Monat“ neben dem Geschäftsjahr: nur Aufträge aus dem Dezember (Testdaten)](bilder/auftraege-monat.png)

Die Summen rechts im Kopf rechnen immer über die Aufträge, die gerade angezeigt werden. Filter, Suche und Auswahl bleiben erhalten, wenn du einen Auftrag öffnest und zurückkommst.

**Ansicht speichern:** Über das Diskettensymbol im Kopf sicherst du die aktuellen Filter (und mit dem Recht **Tabellen anpassen** auch Spalten, Spaltenfilter und Sortierung) als Variante, z. B. „Offene Rechnungen“. Die Auswahlliste daneben wendet eine gespeicherte Variante an, der Papierkorb löscht sie.

## Die Spalten der Liste

![Spalten Auftrag mit Belegen, Route mit Lade- und Entladezeit, Rechnung und Abrechnung (Testdaten)](bilder/auftraege-spalten.png)

| Spalte | Inhalt | Was du anklicken kannst |
| --- | --- | --- |
| **Status** | **Offen**, **Fakturiert** oder **Ohne Rechnung** | ganze Zeile: Auftrag öffnen |
| **Auftrag** | Auftragsnummer, darunter Kennzeichen bzw. bei mehreren LKW „4 Fahrten“ zum Aufklappen. Kleine Marken zeigen Belege in Paperless: **Posteingang**-Symbol = aus E-Mails abgelegt, **Dokumente**-Symbol = eigene Ablage (Ausdrucke, von Hand abgelegt). Die **orange Marke** mit Briefumschlag zeigt eine E-Mail im Posteingang, die sicher zu diesem Auftrag passt (Zahl = Trefferwert, bei mehreren E-Mails deren Anzahl; Warndreieck = bitte genau prüfen) | ganze Zeile: Auftrag öffnen; orange Marke: E-Mail prüfen; „4 Fahrten“: Fahrten aufklappen |
| **Art** | Fracht oder Holzträger | – |
| **Angelegt** | Anlagedatum | – |
| **Kunde**, **Unternehmer** | Namen aus den Kontakten | – |
| **Route · Laden / Entladen** | Orte, darunter mit Pfeil nach oben der Ladetermin des ersten Stops und mit Pfeil nach unten der Entladetermin der letzten Entladestelle (ohne das Recht dafür nur **Route** und eine eigene Spalte **Ladedatum**) | – |
| **Fracht EK** | Preis des Kunden (geht in die Rechnung) | – |
| **Fracht VK** | Preis des Unternehmers (steht im Transportauftrag) | – |
| **Betrag** | Rechnungsbetrag (Fracht EK bzw. Holzträger) | – |
| **Rechnung** | Rechnungsnummer und Datum, „… in Korrektur“, „ohne Rechnung, Datum“, „offen“ oder grün **bereit** (bereit zur Rechnung); darunter ggf. **Dokumente fehlen** und bei mehreren Fahrten z. B. **2 von 4 Rechnungen da** | Mauszeiger: Grund bzw. Vermerk |
| **Abrechnung** | drei Symbole **angelegt · abgerechnet · bezahlt**, darunter z. B. „fällig 05.01.“, „12 Tage überfällig“, „bezahlt 03.01.“ | Mauszeiger: Datum bzw. Rechnungsnummer |

Gestrichelte Symbole sind noch offen, ein farbiges Symbol ist erledigt. **Überfällig** (orange) zeigt die Liste erst drei Tage nach der Fälligkeit; ohne Rechnung abgeschlossene Aufträge gelten als bezahlt.

Über den Spaltenkopf sortierst und filterst du einzelne Spalten. Breite Spalten wie **Art**, **Angelegt** und **Fracht VK** blendet die Liste auf kleinen Bildschirmen aus.

### Spalten anpassen

![Dialog „Auftragsliste anpassen“: Spalten ein- und ausblenden, Filter setzen (Testdaten)](bilder/auftraege-spalten-anpassen.png)

Mit dem Recht **Tabellen anpassen** steht über der Tabelle der Knopf **Spalten**. Im Dialog blendest du Spalten ein und aus, setzt Filter je Spalte (**Filter setzen**) und legst die Sortierung fest; **Zurücksetzen** stellt alles wieder her, **Schließen** übernimmt. Aktive Filter stehen als Zeile über der Tabelle und lassen sich dort mit **x** entfernen. Speicherst du danach die Ansicht als Variante, gehören die Spalten dazu. **Status** und **Auftrag** lassen sich nicht ausblenden.

## Baumansicht: Einnahmen und Ausgaben

![Baumansicht nach Auftragsart und Kunde mit Einnahmen, Ausgaben und Saldo (Testdaten)](bilder/auftraege-baum.png)

Der Umschalter **Liste / Baum** (zwei Symbole rechts in der Leiste) zeigt die Aufträge als Baum: Auftragsart → Kunde → Auftrag. Je Ebene stehen **Einnahmen netto** (Rechnungsbetrag ohne Mehrwertsteuer), **Ausgaben** (Frachtpreis VK aller Fahrten, also der Preis an die Unternehmer) und **Saldo**, im Kopf der **Saldo netto** aller angezeigten Aufträge. Fehlt bei einem Auftrag der Frachtpreis VK noch, ist sein Saldo entsprechend zu hoch.

- **Alle aufklappen** und **Alle zuklappen** (zwei Symbole neben dem Umschalter) öffnen bzw. schließen alle Ebenen.
- Das Kästchen vor einem Auftrag wählt ihn aus, die Nummer öffnet ihn. Unter der Nummer steht der Rechnungsstand; Aufträge, die bereit zur Rechnung sind, sind auch hier grün.
- Alle Knöpfe der Leiste wirken auch hier auf die ausgewählten Aufträge.

## Aufträge auswählen

![Leiste mit drei ausgewählten Aufträgen und den Knöpfen für die Auswahl (Testdaten)](bilder/auftraege-auswahl.png)

Die meisten Knöpfe wirken auf die **ausgewählten** Aufträge: Setze das Häkchen vorn in der Zeile (in der Liste) bzw. das Kästchen (im Baum). Links in der Leiste steht „3 ausgewählt, davon 2 offen“; **Auswahl aufheben** leert sie. Ein Knopf ist grau, solange die Auswahl nicht passt, z. B. **Sammelrechnung** erst ab zwei offenen Aufträgen.

## Vorschläge aus dem Posteingang

![Orange Marken an den Aufträgen, darüber der Hinweis mit „Nur diese Aufträge zeigen“ (Testdaten)](bilder/auftraege-posteingang-marke.png)

Findet der [Posteingang](kapitel:transport-posteingang) für eine E-Mail **eindeutig** einen Auftrag und erreicht der Trefferwert die **Schwelle** (Einstellung, meist 80), zeigt die Auftragsliste das direkt am Auftrag: eine **orange Marke** neben der Auftragsnummer und oben ein Hinweis „… E-Mails aus dem Posteingang passen sicher zu Aufträgen in dieser Liste“. So bestätigst du die Ablage, während du ohnehin in der Liste arbeitest, ohne in den Posteingang zu wechseln.

Es ist dieselbe Bewertung und dieselbe Ablage wie im Posteingang – nichts wird automatisch abgelegt. Unsichere Vorschläge (unter der Schwelle oder mehrere gleich gute Aufträge) erscheinen hier nicht, nur in der Prüfliste.

```ablauf
Posteingang: E-Mail eindeutig, Trefferwert ab Schwelle
Auftragsliste: orange Marke am Auftrag
Du: Marke anklicken und prüfen – oder mehrere markieren und bestätigen
Portal: Dateien am Auftrag ablegen (Paperless bzw. Ablageordner), Marke verschwindet
```

## Aufträge mit mehreren LKW

![Aufgeklappter Auftrag mit vier Fahrten und dem Haken „Rechnung da“ je Unternehmer (Testdaten)](bilder/auftraege-fahrten.png)

Bestellt ein Kunde mehrere LKW, ist das **ein** Auftrag mit mehreren Fahrten (anlegen: [Auftrag erfassen und bearbeiten](kapitel:transport-auftrag-bearbeiten), Abschnitt „Fahrten“). Unter der Auftragsnummer steht dann z. B. **4 Fahrten**.

- **So geht es:** Auf **4 Fahrten** klicken – darunter erscheint je LKW eine Zeile mit Transportauftrag, Unternehmer, Kennzeichen, Ladedatum und Frachtpreis VK. Ist die Rechnung des Unternehmers da, setze rechts den Haken **Rechnung da**. Ein zweiter Klick auf **4 Fahrten** klappt wieder zu. Auf dem Handy steht der Haken gleich neben dem Unternehmer.
- **Wer darf:** abhaken mit dem Recht **Aufträge anlegen und ändern**, auch wenn der Auftrag schon fakturiert ist.
- **Danach:** Der Haken ist sofort gespeichert. In der Zeile des Auftrags steht, wie viele Rechnungen da sind. Legst du eine Rechnung aus dem Posteingang ab, setzt das Portal den Haken selbst, wenn sie eindeutig zu einer Fahrt passt.

## Rückmeldung der Frachtführer

![Filter „Rückmeldung → Heute fällig“: je Fahrt „fehlt noch“, „in Ordnung“ oder „Problem“ mit Notiz (Testdaten)](bilder/auftraege-rueckmeldung.png)

Am Lade- und am Entladetag bittet das Portal jeden Frachtführer um **11:30 Uhr** per E-Mail um ein kurzes Update: eine E-Mail je Frachtführer mit allen seinen Fahrten des Tages. Zu Beginn liegen die E-Mails als **Entwurf** in Outlook, dort prüfst und sendest du sie. Der Frachtführer antwortet über seinen Link oder das Formular in der E-Mail; was eindeutig ist, trägt das Portal selbst ein. Alles andere, z. B. einen Anruf, hältst du hier fest.

```ablauf
Portal, 11:30 Uhr: E-Mail an jeden Frachtführer, der heute lädt oder entlädt
Frachtführer: meldet sich über Link, Formular oder Telefon
Portal: trägt eindeutige Antworten selbst ein
Du: Anrufe eintragen und „Antwort: …“ prüfen
Fehlt noch etwas: „Nochmal erinnern“
```

- **So geht es:** Über der Liste steht, wie viele Rückmeldungen heute noch fehlen. **Heute fällige Aufträge zeigen** (oder Filter **Rückmeldung → Heute fällig**) blendet die Spalten **Rückmeldung Laden** und **Rückmeldung Entladen** ein. Wähle je Fahrt **in Ordnung** oder **Problem**; bei **Problem** fragt das Portal nach einer kurzen Notiz.
- **Wer darf:** festhalten mit dem Recht **Aufträge anlegen und ändern**.
- **Danach:** Es ist sofort gespeichert, darunter stehen Uhrzeit und Benutzer. Wer „in Ordnung“ ist, wird für diesen Termin nicht mehr erinnert. Verschiebst du den Termin, zählt die alte Rückmeldung nicht mehr und das Portal fragt am neuen Tag wieder.

| Zeile unter der Auswahl | Bedeutung |
| --- | --- |
| **Entwurf 11:30** | die E-Mail liegt als Entwurf in Outlook und wartet auf dich |
| **erinnert 11:30** | die E-Mail ist gesendet |
| **13:17, Frachtführer (Link)** oder **(E-Mail)** | der Frachtführer hat selbst gemeldet, über die Antwortseite oder das Formular |
| **Antwort: „…“** | seine Antwort ist nicht eindeutig, oder du hattest schon etwas anderes eingetragen: lesen, Status wählen oder **Geprüft** anklicken |
| **keine E-Mail-Adresse** | der Kontakt hat keine Adresse: im Kontakt nachtragen oder anrufen |
| **E-Mail fehlgeschlagen** | der Mauszeiger nennt den Grund |

> Solange der Filter gesetzt ist, zeigt die Liste alle Geschäftsjahre und blendet die Beträge aus. Mit **Rückmeldung → Alle** ist alles wie vorher.

![Notiz zu einem Problem beim Laden (Testdaten)](bilder/auftraege-rueckmeldung-problem.png)

Auf dem Handy zeigt derselbe Filter die Aufträge als Karten:

![Karten auf dem Handy mit der Auswahl je Fahrt (Testdaten)](bilder/auftraege-rueckmeldung-handy.png)

### So antwortet der Frachtführer

![Antwortseite auf dem Handy des Frachtführers: „Ist entladen“, „Kommt später“ mit Uhrzeit oder „Problem“ (Testdaten)](bilder/auftraege-antwortseite.png)

- **Über den Link:** Er öffnet die Seite ohne Anmeldung und sieht nur seine eigenen Termine aus dieser E-Mail, keine Kunden und keine Preise. **Ist geladen** oder **Ist entladen** ist ein Tipp, **Kommt später** fragt nach der Uhrzeit, **Problem** nach dem Grund. Der Link gilt 3 Tage; seine Meldung kann er bis dahin ändern. Unten schaltet er auf Englisch um.
- **Über das Formular in der E-Mail:** Er klickt auf Antworten und schreibt hinter die Pfeile **OK**, eine **Uhrzeit** oder was los ist. „OK“ und Uhrzeiten trägt das Portal ein, sobald die Antwort im Posteingang ankommt (etwa alle 15 Minuten). Freie Texte zeigt es dir als **Antwort: „…“**.
- **Danach:** „Kommt später“ steht als **Problem** mit der Notiz „kommt später, ca. 16:15 Uhr“ in der Liste.

> Was du von Hand eingetragen hast, überschreibt eine Antwort nie. Öffne Antworten auf die Erinnerung möglichst nicht vorher in Outlook: Das Portal holt nur ungelesene E-Mails ab.

## Grüne Zeilen: bereit zur Rechnung

![Grüne Zeilen mit „bereit“ in der Spalte Rechnung; Aufträge mit oranger Marke sind noch nicht bereit (Testdaten)](bilder/auftraege-bereit.png)

Eine Zeile wird **grün**, sobald du den Auftrag fakturieren kannst. In der Spalte **Rechnung** steht dann mit Häkchen **bereit**; der Mauszeiger nennt die Papiere, z. B. „1 Eingangsrechnung, 2 Ablieferbelege“. Dafür muss alles zutreffen:

- Der Auftrag ist **offen**: keine Rechnung, auch keine zur Korrektur geöffnete, und nicht ohne Rechnung abgeschlossen.
- Aus dem Posteingang liegt mindestens eine **Eingangsrechnung oder ein Ablieferbeleg** (CMR, Lieferschein) am Auftrag in **Paperless**.
- Es wartet **keine E-Mail** mehr auf deine Prüfung: keine orange Marke, nichts vorgemerkt, keine gescheiterte Ablage.
- Im Auftrag ist **Dokumente fehlen** nicht eingeschaltet.

Mit **Status → Bereit zur Rechnung** siehst du nur diese Aufträge, markierst sie und klickst **Einzelrechnungen**. Nach dem Fakturieren ist die Zeile nicht mehr grün. Grün ist ein Hinweis, keine Sperre: Rechnungen kannst du weiter für jeden offenen Auftrag erstellen.

> Bei mehreren Fahrten zählen statt der Papiere die Haken: Grün wird der Auftrag erst, wenn bei **jeder** Fahrt **Rechnung da** abgehakt ist.

> Fehlt noch ein Beleg, schalte im Auftrag **Dokumente fehlen** ein – dann bleibt er weiß, bis du den Schalter wieder ausschaltest.

## Funktionen im Einzelnen

### Neu → Frachtauftrag / Holzträgerauftrag

![Menü „Neu“ mit Frachtauftrag, Frachtauftrag aus Beleg und Holzträgerauftrag (Testdaten)](bilder/auftraege-neu.png)

- **So geht es:** **Neu** klicken und **Frachtauftrag** oder **Holzträgerauftrag** wählen. Die leere Erfassungsmaske öffnet sich, siehe [Auftrag erfassen und bearbeiten](kapitel:transport-auftrag-bearbeiten).
- **Wer darf:** Disposition, Recht **Aufträge anlegen und ändern**.
- **Danach:** Nach **Speichern** kommst du zurück in die Liste, die Meldung nennt die neue Auftragsnummer.

### Neu → Frachtauftrag aus Beleg…

![Dialog „Frachtauftrag aus Beleg“ mit der Ablagefläche (Testdaten)](bilder/auftraege-aus-beleg.png)

- **So geht es:** **Neu → Frachtauftrag aus Beleg…** wählen und die Bestellung des Kunden (PDF oder Foto) in die Fläche ziehen oder anklicken und auswählen. Das Portal liest den Beleg und öffnet die Erfassungsmaske vorausgefüllt.
- **Wer darf:** Recht **Auftrag aus Beleg**; die Funktion muss eingeschaltet sein.
- **Danach:** Nichts ist gespeichert, bis du **Speichern** klickst. Sieht der Beleg nicht nach einem Frachtauftrag aus, bleibt der Dialog mit einem Hinweis offen; **Abbrechen** schließt ihn. Mehr in [Auftrag erfassen und bearbeiten](kapitel:transport-auftrag-bearbeiten).

### Auftrag → Zusammenführen (mehrere Fahrten) …

![Rückfrage „Aufträge zusammenführen“ (Testdaten)](bilder/auftraege-zusammenfuehren.png)

- **So geht es:** mindestens zwei **offene** Aufträge desselben Transports auswählen, **Auftrag → Zusammenführen (mehrere Fahrten) …**. Die Rückfrage nennt, welcher Auftrag bleibt und wie viele Fahrten er danach hat. **Zusammenführen** bestätigt.
- **Wer darf:** Recht **Aufträge anlegen und ändern**.
- **Danach:** Die anderen Aufträge werden zu weiteren Fahrten (Unternehmer, Kennzeichen, Fahrzeugtyp, Frachtpreis VK, Ladedatum), Frachtpreis EK wird addiert, Besonderheiten und zugeordnete Dokumente ziehen um. Ihre Nummern entfallen und werden nicht neu vergeben. Das lässt sich **nicht automatisch rückgängig** machen. Zusammenführen lassen sich nur Frachtaufträge ohne Holzträger mit demselben Kunden, demselben Rechnungsempfänger, gleicher Mehrwertsteuer und denselben Lade- und Entladestellen; sonst nennt eine Meldung den Grund. Weicht die Auftragsnr. Kunde oder Ladenummer ab, gilt die des bleibenden Auftrags (Hinweis in der Rückfrage).

### Orange Marke „Posteingang“ (E-Mail prüfen)

![Die Detailansicht des Posteingangs als Dialog über der Auftragsliste (Testdaten)](bilder/auftraege-posteingang-dialog.png)

- **So geht es:** In der Spalte **Auftrag** auf die **orange Marke** klicken (der Mauszeiger zeigt Betreff und Trefferwert). Es öffnet sich die Detailansicht der E-Mail – genau dieselbe wie in der Prüfliste des Posteingangs: Anhänge mit **Vorschau**, **Aufteilen…**, **Auftrag daraus anlegen**, die Begründung des Vorschlags und der Auftrag. Dort **Ablage in Paperless** bzw. **Ablage bestätigen und in Ordner übertragen** (je nach Ablageziel, mit **E-Mail danach löschen** für nicht gewählte Dateien), den Auftrag ändern, **Ignorieren** oder **Neu bewerten**. Hat der Auftrag mehrere E-Mails, wählst du sie oben im Dialog; nach jeder erledigten E-Mail kommt die nächste, nach der letzten schließt der Dialog. **Im Posteingang öffnen** wechselt in die App Posteingang.
- **Wer darf:** Funktion **Posteingang** eingeschaltet, Rechte **Posteingang bearbeiten** und **Aufträge anzeigen und drucken**. Ohne diese Rechte gibt es keine Marke.
- **Danach:** Abgelegte oder ignorierte E-Mails verschwinden aus der Marke und aus „Zu prüfen“ im Posteingang. Die Liste lädt beim Schließen des Dialogs einmal neu (Belege in Paperless).
- **Du musst nicht warten:** Die Ablage in Paperless dauert einige Sekunden. Du kannst den Dialog schließen und gleich den nächsten Auftrag bearbeiten – er bleibt offen, wenn die Ablage fertig wird. Unten erscheint nur eine kurze Meldung. Klappt eine Ablage nicht, steht der Fehler mit dem Betreff der E-Mail über der Liste.

### Vorschläge bestätigen

![Zwei markierte Aufträge mit Vorschlag und der Knopf „Vorschläge bestätigen (2)“ (Testdaten)](bilder/auftraege-vorschlaege-bestaetigen.png)

- **So geht es:** Am schnellsten mit dem Filter **Posteingang → Mit Vorschlag** (oder im Hinweis **Nur diese Aufträge zeigen**), dann die Aufträge markieren und **Vorschläge bestätigen (n)** klicken. Die Rückfrage nennt jede E-Mail mit Auftrag und Trefferwert und welche nicht dabei sind; **Bestätigen und ablegen**.
- **Wer darf:** wie bei der orangen Marke.
- **Danach:** Jede E-Mail wird mit allen offenen Dateien am vorgeschlagenen Auftrag abgelegt – wie **Ablage bestätigen** im Posteingang (Ablageziel Paperless oder Ablageordner, Unterordner „Eingang“). Oben läuft „E-Mail 1 von 3 wird abgelegt …“, danach eine Meldung; was nicht klappt, steht rot oben in der Liste.
- **Nicht dabei** sind E-Mails, die vorher ein Mensch ansehen sollte: Rechnungen an eine **frühere Firmierung** oder mit unklarem Empfänger (Warndreieck an der Marke), im Reiter Posteingang schon **vorgemerkte** E-Mails und E-Mails ohne Datei. Diese öffnest du über die orange Marke.

![Rückfrage „Vorschläge aus dem Posteingang bestätigen“ mit den E-Mails und den ausgelassenen (Testdaten)](bilder/auftraege-vorschlaege-rueckfrage.png)

### Auftrag → Ausblenden (ohne Rechnung abschließen) …

![Rückfrage „Ausblenden (ohne Rechnung abschließen)“ mit Pflichtfeld Grund (Testdaten)](bilder/auftraege-ohne-rechnung.png)

- **So geht es:** offene Aufträge auswählen, **Auftrag → Ausblenden (ohne Rechnung abschließen) …**, einen **Grund** eintragen (Pflicht), **Abschließen**.
- **Wer darf:** Recht **Aufträge anlegen und ändern**.
- **Danach:** Die Aufträge verschwinden aus **Offen**, gelöscht wird nichts. Sie stehen unter Status **Ohne Rechnung**, der Grund im Mauszeiger der Spalte **Rechnung** und im Änderungsbeleg. Für die Abrechnung gelten sie als bezahlt. Der Posteingang erkennt E-Mails zu diesen Aufträgen nur noch an einer Nummer (z. B. der Auftragsnummer), nicht mehr am Absender.

### Auftrag → Wieder öffnen

- **So geht es:** ohne Rechnung abgeschlossene Aufträge auswählen, **Auftrag → Wieder öffnen**.
- **Wer darf:** Recht **Aufträge anlegen und ändern**.
- **Danach:** Die Aufträge sind wieder **Offen**.

### Nochmal erinnern

- **So geht es:** Filter **Rückmeldung** setzen, Aufträge markieren, **Nochmal erinnern**, bestätigen. Auf dem Handy gilt der Knopf für alle angezeigten Aufträge.
- **Wer darf:** Recht **Versenden**.
- **Danach:** Die Frachtführer dieser Aufträge bekommen noch eine E-Mail, wenn sie heute laden oder entladen und noch nicht „in Ordnung“ sind. Ob Entwurf oder gesendet, richtet sich nach den Einstellungen.

### Einzelrechnungen, Sammelrechnung, Rechnung korrigieren, Rechnung entfernen, Zahlung

Diese Knöpfe erklärt das Kapitel [Rechnungen und Zahlungen](kapitel:transport-rechnungen).

### Drucken, Neu ablegen, Versenden…, E-Rechnung / Paperless, Ablageordner

Diese Knöpfe erklärt das Kapitel [Drucken, Ablage und Versand](kapitel:transport-drucken-versenden).

### Dateien auf eine Zeile ziehen

![Eine Datei wird auf die Zeile eines Auftrags gezogen, die Zeile ist gestrichelt markiert (Testdaten)](bilder/auftraege-ziehen.png)

- **So geht es:** Eine oder mehrere Dateien (z. B. aus dem Explorer oder Outlook) auf die **Zeile** eines Auftrags ziehen. Die Zeile wird gestrichelt umrandet, loslassen legt ab.
- **Wer darf:** Recht **Aufträge anlegen und ändern**.
- **Danach:** Die Dateien landen wie im Abschnitt **Dokumente** des Auftrags im Ablageordner und, wenn eingerichtet, in Paperless (Feld „Auftrag“). Unten im Bild läuft die Ablage mit Fortschritt. Ist weder Paperless noch ein Ablageordner eingerichtet, kommt eine Fehlermeldung.

## Gut zu wissen

- Die Liste lädt immer das gewählte **Geschäftsjahr**. Suchst du einen alten Auftrag, stelle **Alle Jahre** ein.
- **Fracht EK** ist der Preis des Kunden, **Fracht VK** der des Unternehmers – so heißen die Felder seit der Übernahme aus SAP.
- Fehlen die Firmendaten (Name, Bank), steht oben ein Hinweis mit **Einstellungen öffnen** (nur mit dem Recht **Stammdaten pflegen**).

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Keine orange Marke, obwohl im Posteingang eine E-Mail wartet | Die Marke gibt es nur für eindeutige Vorschläge ab der Schwelle und für Aufträge im gewählten Geschäftsjahr und Status. Unsichere E-Mails prüfst du in der Prüfliste des Posteingangs. Ohne Funktion oder Rechte **Posteingang** fehlt die Marke ganz. |
| **Vorschläge bestätigen** ist grau | Unter den markierten Aufträgen ist keine E-Mail, die ohne Prüfung abgelegt werden darf – die orange Marke anklicken. |
| Ein Auftrag wird nicht grün | Offene E-Mail (orange Marke, Vormerkung) erledigen und **Dokumente fehlen** prüfen. Von Hand hochgeladene Dateien und eigene Ausdrucke zählen nicht, ebenso die Bestellung des Kunden – nur Rechnung und Ablieferbelege aus dem Posteingang in Paperless. |
| Ein Auftrag fehlt | **Geschäftsjahr**, **Monat**, **Status**, **Zahlung** und **Suche** prüfen; ein Spaltenfilter steht als Zeile über der Tabelle. |
| Um 11:30 Uhr ging keine Erinnerung hinaus | In den Einstellungen muss ein **Absender-Postfach** stehen, siehe [Einrichtung](kapitel:transport-einrichtung). Aufträge mit Rechnung, ausgeblendete Aufträge und solche mit **Nicht erinnern** sind ausgenommen, ebenso Fahrten ohne Lade- oder Entladedatum. |
| Ein Frachtführer hat per E-Mail geantwortet, aber der Status ist noch „fehlt noch“ | Die Antwort kommt mit dem nächsten Abruf des Posteingangs. Wurde sie in Outlook schon geöffnet oder ruft das Portal dieses Postfach nicht ab, trägst du sie von Hand ein. |
| Knopf ist grau | Die Auswahl passt nicht, z. B. **Einzelrechnungen** nur für offene Aufträge, **Zahlung** nur für fakturierte. |
| „Zusammenführen nicht möglich“ | Die Meldung nennt den Grund, z. B. anderer Kunde, andere Route, Holzträger oder schon eine Rechnung. |
| Spalte **Abrechnung** fehlt | Das Recht **Abrechnungsstatus sehen** fehlt oder die Funktion ist abgeschaltet. |
