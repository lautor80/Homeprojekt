---
titel: FI-Belege und Bankimport
teil: 5
reihenfolge: 30
apps: /tco/fi
fuer: Kassenwart
stand: 2027-01-01
---
In den FI-Belegen führst du die Buchhaltung des Vereins: Kontoauszüge einlesen, Kasse und Konten ohne Bankdatei von Hand buchen, Zahlungen den Hallenrechnungen zuordnen, Belege aus Paperless verknüpfen und falsche Buchungen korrigieren. Konto, Datum und Betrag einer Buchung bleiben unverändert: Sie korrigierst du nur über ein Storno. Die Gegenkonten kannst du mit eigenem Recht über **Kontierung ändern** anpassen.

Du findest die App im Menü unter **Finanzen → FI-Belege**.

![FI-Belege: Kontobewegungen mit Gegenkonto, Beleg und Rechnung (Beispiel mit erfundenen Namen, Beträge verfremdet)](bilder/fi-belege.png)

## Die Seite auf einen Blick

![Kopf der FI-Belege: Knöpfe, Buchungszeitraum, Geldkonto, Anfangsbestand und Saldo (Beträge verfremdet)](bilder/fi-kopf.png)

| Bereich | Was du dort findest |
| --- | --- |
| Kopf rechts | die Knöpfe **Neue Ansicht**, **Importieren**, **Manuelle Buchung**, **Kassensturz**, **Überweisung an Einreicher**, **Geldkonto tauschen**, **Kontoblätter**, **Perioden**, **Trefferqualität**, **Automatik**, **Änderungshistorie** und **Hilfe**, dazu die Auswahl der Ansicht (z. B. **Standardansicht**) mit Speichern |
| Kopf links | Auswahl von **Buchungszeitraum** und **Konto**, Knopf **Go** |
| Kopf ganz rechts | **Jahresanfang** und **Saldo aktuell** bei Geldkonten, sonst **Summe im Zeitraum** |
| Über der Tabelle | Hinweise (z. B. abgeschlossene Perioden), Titel mit Konto und Zeitraum, Filter **Alle / Ohne Belege / Mit Belegen** (und **Kontierung unvollständig**, wenn es solche Buchungen gibt), Umschalter **Liste / T-Konten** |
| Tabelle | je Tag eine Gruppe mit Tagessaldo, darunter die Buchungen des Tages |

Welche Knöpfe du siehst, hängt von deinen Rechten ab: Buchen, Stornieren, Kontierung ändern, Geldkonto tauschen und Perioden abschließen sind jeweils eigene Rechte. Bankimport und manuelle Buchung lassen sich außerdem in den Einstellungen abschalten.

Mit **Neue Ansicht** im Kopf schaltest du auf die neue Darstellung um (nächster Abschnitt). Alle weiteren Abschnitte beschreiben die bisherige Ansicht; Dialoge und Buchungsregeln sind in beiden gleich.

## Neue Ansicht

Die neue Ansicht zeigt oben, was zu tun ist, und rechts alles zur gewählten Buchung. Sie ergänzt die bisherige Ansicht: Mit **Neue Ansicht** und **Bisherige Ansicht** im Kopf wechselst du jederzeit hin und her. Das Portal merkt sich deine Wahl auf allen Geräten, andere Benutzer betrifft sie nicht. Auf dem Handy steht der Knopf im Menü **…**.

![Neue Ansicht: Aufgabenleiste, Suche, Liste mit Vorzeichen und Seitenbereich mit passendem Beleg (Testdaten)](bilder/fi-neu-liste.png)

### Aufgabenleiste

| Feld | Zählt | Klick |
| --- | --- | --- |
| **Neue Bankumsätze** | abgerufene Umsätze der letzten 30 Tage, die noch nicht gebucht sind; darunter, wie viele sicher zugeordnet sind | öffnet **Bankumsätze buchen** |
| **Buchungen ohne Beleg** | Buchungen der letzten 12 Monate auf allen Konten, ohne Stornos und ohne **Kein Beleg nötig** | öffnet **Fehlende Belege** |
| **Einträge der Automatik prüfen** | offene Einträge der Kontrolllisten | öffnet **Automatik** |
| **Überweisungen an Einreicher offen** | Auslagen, die noch zu erstatten sind | öffnet **Überweisung an Einreicher** |

Eine grüne Null heißt: nichts zu tun. Bankumsätze erscheinen nur, wenn ein Konto per FinTS abgerufen wird.

### Suchen und filtern

- **Suchfeld**: sucht im angezeigten Zeitraum nach Text, Betrag (z. B. „243,18“), Konto, Belegnummer, Rechnungsnummer, Projekt und letzter Notiz.
- **Konto** und **Zeitraum** wirken sofort, einen Knopf **Go** gibt es hier nicht. Mit den Pfeilen gehst du einen Monat zurück oder vor.
- **Alle**, **Ohne Beleg**, **Rechnung offen**, **Mit Beleg**: **Rechnung offen** zeigt Zahlungseingänge, denen noch eine Hallenrechnung fehlt oder deren Rechnung erst teilweise bezahlt ist.
- **Kontierung unvollständig**: zeigt Buchungen im gewählten Zeitraum, bei denen Soll und Haben nicht gleich hoch sind. In der Liste steht dort, wie viel noch **offen** ist. So korrigierst du sie: siehe **Kontierung ändern** weiter unten.
- Beträge tragen ein Vorzeichen: **+** Geld kommt herein, **−** Geld geht hinaus.

### Buchung im Seitenbereich

Klicke auf eine Buchung. Rechts (auf schmalen Bildschirmen als Fenster) siehst du Beleg, Rechnung, Gegenkonto, Projekt und Notizen. Am Rechner bleiben Kopf, Filter und Seitenbereich stehen, nur die Liste der Buchungen rollt.

Geht eine Buchung auf mehrere Gegenkonten (z. B. Hallenmiete und Winterhallenrunde), steht in der Liste unter der Buchung je Gegenkonto eine Zeile mit dem Teilbetrag. Ein Minus davor heißt: Dieser Teil läuft gegen die Buchung, z. B. eine Gebühr. Ab sechs Gegenkonten siehst du die ersten fünf, **+ … weitere** zeigt den Rest. Den ganzen Buchungssatz öffnest du rechts mit **T-Konten**.

### SumUp-Zahlungen auf 1360 verfolgen

![Konto 1360 Geldtransit: jede Online-Zahlung als eigener Posten mit „offen“ oder „ausgeglichen mit Beleg …“, rechts die Auszahlung mit drei Rechnungen (Testdaten)](bilder/fi-online-posten.png)

Wähle das Konto **1360 Geldtransit**. Alle SumUp-Zahlungen laufen darüber. Jede steht dort zweimal: im Plus, wenn der Kunde bezahlt, im Minus, wenn SumUp auszahlt.

| Zahlung | Am Zahltag | Bei der Auszahlung | Referenz |
| --- | --- | --- | --- |
| Online, z. B. Hallenstunde | 1360 an 8003 | 1200 an 1360 | TCO-OZ-… und Rechnungsnummer |
| Am Kartenleser im Clubhaus | 1360 an 8005 | 1200 an 1360 | TCO-KL-… |

Kartenzahlungen bucht das Portal stündlich, wenn es die Zahlungen von SumUp abholt. Einen Beleg brauchst du dafür nicht, die Transaktionsnummer steht als Notiz an der Buchung.

- **offen**: Der Kunde hat bezahlt, das Geld ist noch nicht auf dem Vereinskonto. Der Filter **Offen** zeigt nur diese Posten im gewählten Zeitraum. Die Zeile unter den Filtern nennt die Summe über alle Zeiträume.
- **ausgeglichen mit Beleg …**: Dieser Beleg ist die Gegenseite, bei der Zahlung die Auszahlung und umgekehrt.
- Bei einer Auszahlung stehen rechts unter **Rechnung** alle enthaltenen Rechnungen mit Konto, Betrag und Stand. Ein Klick auf die Nummer zeigt ihre Zahlungen.
- Öffnest du die Belege aus einer Zeile, erscheint zuerst die Rechnung dieser Zeile. Fehlt sie in Paperless, sagt das ein Hinweis.

Den Filter und die Angaben gibt es auch in der bisherigen Ansicht. Wie die Buchungen zusammenhängen, zeigen die T-Konten unter [Onlinezahlungen](kapitel:tco-zahlungen).

### Kontoauszüge ablegen und zuordnen

Zieh die PDF-Kontoauszüge der Bank einfach in die FI-Belege, auch mehrere auf einmal und egal auf welche Stelle. Das Portal erkennt sie und öffnet **Kontoauszüge**. Am Rechner kommst du auch über **Mehr**, **Kontoauszüge** dorthin, ebenso mit **Kontoauszüge** oben in **Bankumsätze buchen**. Das gilt für die Auszüge der Volksbank wie für die der Sparkasse.

1. Je Auszug siehst du Zeitraum, Endsaldo und wie viele Zeilen zu einer Buchung passen.
2. Liegt das Buchungsdatum mehrere Tage daneben, fragt das Portal nach: Hake **Passt** an, wenn es dieselbe Zahlung ist. Zeilen mit **noch nicht gebucht** fehlen in den FI-Belegen.
3. **Auszüge ablegen und zuordnen** legt die PDFs in Paperless ab und verknüpft die Buchungen. Der Auszug gilt in Paperless sofort als zugeordnet (Feld **SAP**), auch wenn noch Zeilen offen sind – die offenen Zeilen siehst du hier in der Übersicht.

An jeder Buchung steht danach rechts der **Kontoauszug** mit Nummer und Blatt; ein Klick öffnet das PDF. Der Auszug ersetzt keine Rechnung: Eine Zahlung ohne Rechnung bleibt unter **Ohne Beleg**. Bei Kontoabschluss („Abschluss per …“), Rücklastschriftgebühren und Darlehensraten („Teilzahlung Darlehen“) gilt der Auszug von selbst als Beleg, denn andere Unterlagen gibt es dazu nicht. Beim Kontoabschluss siehst du auch die Einzelposten aus der Anlage. Reicht dir der Auszug auch sonst, klicke auf **Kontoauszug genügt**.

#### Offene Zeilen buchen

Zeilen ohne Buchung buchst du direkt aus dem Auszug, auch auf Konten ohne Bankdatei wie der Sparkasse (1210).

1. Lege den Auszug ab. Klicke in **Kontoauszüge** auf **offene Zeilen buchen**. Du kannst auch in **Bankumsätze buchen** das Konto wählen: Bei Konten ohne Bankdatei erscheinen die Zeilen von selbst, bei den anderen klickst du im Hinweis auf **Anzeigen**.
2. Das Portal schlägt Gegenkonto, Hallenrechnung und Beleg vor wie bei Bankumsätzen. Entgelte der Bank kommen auf das Konto, auf das du sie bisher gebucht hast, sonst auf 4970.
3. Prüfe jede Zeile und klicke auf **Passt, weiter**. Gebucht wird erst mit **… Umsätze buchen**.

![Bankumsätze buchen: offene Zeilen eines Kontoauszugs auf Konto 1210 mit Buchungsvorschlag (Testdaten)](bilder/fi-auszug-buchen.png)

Die neue Buchung ist sofort mit dem Auszug verknüpft, bei Entgelten ist er auch der Beleg. Steht an einer Zeile **Vielleicht schon gebucht**, buche sie nicht neu: Bestätige die vorhandene Buchung in **Kontoauszüge** mit **Passt**. Bestehende Buchungen werden nur verknüpft und nicht geändert.

Die Übersicht ist nach Konten unterteilt, z. B. **1200**, **1210** und **654**. Am Konto steht, wie viele Zeilen noch offen sind; mit dem Pfeil klappst du es zu. Dort siehst du auch, welche Auszüge fehlen und welche Zeilen offen sind. Buchst du eine Zahlung später, wird sie dem Auszug von selbst zugeordnet.

#### Auszüge fotografieren oder scannen

Hast du den Auszug nur auf Papier, liest das Portal auch Fotos und Scans: die Auszüge der **Bank 1 Saar** (Konto 1200 und Darlehen) und die schmalen Zettel der **Kreissparkasse** (Konto 1210). Das PDF der Bank legst du weiter wie gewohnt ab, es wird sofort und ohne Texterkennung gelesen.

1. Öffne **Kontoauszüge** und wähle einen Weg:
   - **Scannen**: Seiten nacheinander mit der Kamera fotografieren. Auf dem Handy öffnet sich sofort die Kamera.
   - **Fotos** (JPG, PNG) in das Feld ziehen oder anklicken und auswählen. Nimm alle Seiten eines Auszugs zusammen, sie werden ein PDF.
   - Ein gescanntes **PDF** ablegen.
   - **Aus Paperless wählen**, wenn das Dokument dort schon liegt: aus der Liste nehmen oder die **Paperless-Dokument-ID** eingeben.
2. Das Portal liest die Seiten. Das dauert etwa 15 bis 20 Sekunden je Seite, bei neun Seiten also gut zwei Minuten; bei schlecht lesbaren Stellen länger. Lass den Dialog solange offen.
3. Prüfe Konto, Zeitraum und Zuordnung und klicke auf **Auszug ablegen und zuordnen**.

![Kontoauszüge: Feld für PDF und Fotos, daneben Scannen, darunter die Auswahl aus Paperless (Testdaten)](bilder/fi-auszug-ablegen.png)

Fotografiere **alle Seiten** des Auszugs, auch die Anlagen; die Reihenfolge ist egal. Ist eine Seite unlesbar oder fehlt sie, nennt das Portal ihre Nummer. Bei den Zetteln der Sparkasse dürfen mehrere auf einem Foto und mehrere Auszüge in einer Datei sein.

![Kontoauszüge: Zwei fotografierte Auszüge aus einer Datei, Konto 1210 vorgeschlagen, alle Zeilen zugeordnet (Testdaten)](bilder/fi-auszug-foto.png)

Bei Kontoführung und Kartenentgelt gilt der Auszug als Beleg, die Einzelposten kommen aus der Anlage. Ergibt alter Kontostand plus Zeilen nicht den neuen Kontostand, übernimmt das Portal den Auszug nicht. Fotografiere ihn dann gerade, vollständig und ohne Schatten noch einmal. In den Texten kann auf Fotos einmal ein Umlaut oder Leerzeichen fehlen; die Beträge sind nachgerechnet.

Ein Klick auf den Knopf mit der Belegnummer (z. B. **Beleg 3440**) öffnet das Dokument in Paperless. Hängen mehrere Belege an der Buchung, wechselst du die Vorschau mit **Vorschau** und der Nummer.

1. Fehlt der Beleg, steht dort der beste Treffer aus Paperless mit Vorschau und dem Grund, warum er passt. **Zuordnen** hängt ihn an.
2. Sonst wählst du **Anderer Beleg** bzw. **Beleg suchen**, **Scannen**, **Wie frühere Zahlung** oder **Kein Beleg nötig**. Eine Datei kannst du auch auf die Zeile oder den Seitenbereich ziehen.
3. **Hallenrechnung zuordnen** ist durchsuchbar; Rechnungen über genau den Betrag stehen oben.
4. Eine **Notiz** speicherst du mit Enter.

Unten stehen **T-Konten**, **Änderungshistorie** und **Stornieren**. Seltene Funktionen (Trefferqualität, Perioden, Geldkonto tauschen, der Bankimport wie bisher) findest du im Kopf unter **Mehr**.

### Kein Beleg nötig

Zu mancher Buchung gibt es keinen Beleg, z. B. bei der Umbuchung vom Darlehen auf das Bankkonto.

1. Wähle **Kein Beleg nötig**.
2. Trage einen kurzen **Grund** ein oder übernimm einen Vorschlag, dann **Übernehmen**.

Die Buchung zählt nicht mehr als Buchung ohne Beleg, auch nicht in der Vereinsübersicht. Grund, Name und Datum bleiben an der Buchung sichtbar und stehen in der Kassenprüfung. **Markierung aufheben** nimmt sie zurück; ordnest du doch einen Beleg zu, entfällt sie von selbst. In der bisherigen Ansicht steht der Hinweis unter der Beschreibung; ihr Filter **Ohne Belege** zählt diese Buchungen weiter mit.

### Fehlende Belege der Reihe nach

![Fehlende Belege: links die Buchungen, in der Mitte die besten Treffer, rechts die Vorschau (Testdaten)](bilder/fi-neu-fehlende-belege.png)

1. Klicke in der Aufgabenleiste auf **Buchungen ohne Beleg**.
2. Links stehen die Buchungen, in der Mitte die besten Treffer, rechts die Vorschau. Vorausgewählt ist nur ein eindeutiger Treffer: Betrag und Zeitraum stimmen, dazu Absender oder Rechnungsnummer, und kein zweiter Beleg passt genauso gut.
3. **Zuordnen und weiter** (oder **Enter**) hängt den Beleg an und springt zur nächsten Buchung. Mit den Pfeiltasten **↑ ↓** wechselst du die Buchung.
4. **Überspringen**, **Kein Beleg nötig**, **In allen Belegen suchen** und **Scannen** stehen daneben.
5. Brauchen mehrere Buchungen keinen Beleg, hake sie links an und wähle **Kein Beleg nötig (Anzahl)**. Ein **Grund** gilt dann für alle; der Dialog zeigt sie vorher zur Kontrolle. **Alle ohne Treffer** hakt alle Buchungen an, zu denen kein Beleg gefunden wurde, **Auswahl aufheben** nimmt die Haken zurück.

Unter **Zeitraum** wählst du die letzten 12 Monate oder Konto und Zeitraum der Liste. Das Suchfeld darunter filtert beim Tippen nach Text, Betrag, Datum oder Belegnummer. Unter **Konten** wählst du ein oder mehrere Konten; eine Buchung erscheint, wenn eines davon ihr Geldkonto oder ihr Gegenkonto ist. **Alle ohne Treffer** und **Kein Beleg nötig** gelten nur für die angezeigten Buchungen.

### Rechnung der Buchung als Beleg

![Fehlende Belege: Die Rechnung zur Vorkasse-Buchung ist ausgewählt, rechts die Vorschau des PDF (Testdaten)](bilder/fi-neu-rechnung-als-beleg.png)

Bezahlt jemand per Vorkasse oder **Jetzt bezahlen**, legt das Portal die Rechnung gleich nach der Zahlung in Paperless ab und hängt sie als Beleg an die Buchung. Ist Paperless gerade nicht erreichbar, holt der Job **Online-Zahlungen prüfen** das nach. Du musst nichts tun.

Fehlt einer älteren Buchung mit Rechnungsnummer noch der Beleg, steht ihre Rechnung unter **Fehlende Belege** als **Rechnung zur Buchung** und ist schon ausgewählt. **Zuordnen und weiter** legt das PDF in Paperless ab und ordnet es zu. Rechnungen anderer Personen mit gleichem Betrag erscheinen bei einer solchen Buchung nicht.

### Alte Einzüge belegen

Lastschrifteinzüge aus der Zeit vor der Sollstellung stehen je Mitglied als eigene Buchung in den FI-Belegen und haben keinen Beleg. Das Portal erzeugt dafür je Einzug ein Protokoll.

1. Klicke unter **Fehlende Belege** oben auf **Alte Einzüge belegen**.
2. Wähle das **Jahr**. Die Liste zeigt je Einzug den Tag der Gutschrift, die Anzahl der Buchungen, die Summe, das Geldkonto mit der externen Belegnummer und die Erlöskonten.
3. Alle Einzüge sind angehakt. Nimm den Haken heraus, wenn ein Eintrag kein Lastschrifteinzug ist.
4. **Protokolle erzeugen und zuordnen** legt je Einzug ein PDF im Vereinslayout in Paperless ab (Dokumenttyp **Lastschriften**) und hängt es an alle Buchungen des Einzugs.

Als Einzug gelten mindestens fünf Zahlungseingänge auf einem Geldkonto mit gleichem Tag und gleicher externer Belegnummer. Das Protokoll listet jede Buchung mit Text, Erlöskonto und Betrag. Es entsteht aus den Buchungen selbst; die Summe der Gutschrift belegt der Kontoauszug. Gebucht wird dabei nichts.

### Bankumsätze buchen

![Bankumsätze buchen: Gegenkonto fehlt, Bitte prüfen, Bereit zum Buchen, rechts der gewählte Umsatz (Testdaten)](bilder/fi-neu-bankumsaetze.png)

1. Klicke auf **Bankumsätze buchen**. Schon abgerufene Umsätze erscheinen von selbst; **Von der Bank abrufen** holt neue. Eine Datei legst du unter **Datei oder Zeitraum** ab.
2. Die Umsätze sind sortiert: **Gegenkonto fehlt**, **Bitte prüfen**, **Bereit zum Buchen**, **Später klären**, **Schon gebucht**. Sichere Treffer stehen gleich unter **Bereit zum Buchen**.
3. Klicke einen Umsatz an und kontiere ihn rechts: Rechnung, Gegenkonto, **Betrag aufteilen**, Buchungstext, Notiz, Beleg. **Passt, weiter** macht ihn bereit und öffnet den nächsten.
4. Unten bucht **… Umsätze buchen** alles, was bereit ist. Der Rest bleibt stehen.
5. Gebuchtes wandert nach **Schon gebucht**. Ist nichts mehr übrig, steht dort **Alle Umsätze sind gebucht** und der Knopf verschwindet.
6. Hast du den Auszug der Bank als PDF, klicke oben auf **Kontoauszüge**: ablegen oder aus Paperless wählen, und das Portal verknüpft ihn mit den Buchungen. Umsätze, die du erst danach buchst, ordnet es dem Auszug von selbst zu.

Jeder Umsatz lässt sich nur einmal buchen, auch wenn du zweimal klickst oder zwei Kassenwarte gleichzeitig arbeiten. Kommt die Meldung **Schon gebucht**, hat das Portal nichts gebucht, auch die übrigen Umsätze der Auswahl nicht: Lade die Umsätze neu und buche den Rest. Nach einem Storno kannst du den Umsatz wieder buchen.

Was du eingetragen hast, bleibt gespeichert, auch wenn du die Seite verlässt oder die Umsätze neu lädst (120 Tage, für alle Kassenwarte sichtbar). **Noch offen** zeigt, wie viel danach noch zum Endsaldo der Bank fehlt. Beim Öffnen der Seite bucht das Portal nichts; nur **Von der Bank abrufen** und eine neue Datei stoßen die **Automatik** an, wenn sie eingeschaltet ist.

### Neue Ansicht auf dem Handy

![Neue Ansicht auf dem Handy: Aufgaben, Suche und Buchungen untereinander (Testdaten)](bilder/fi-neu-handy.png)

Alles steht untereinander. Tippe auf eine Buchung, um sie als Fenster zu öffnen; mit **Scannen** fotografierst du den Beleg gleich dazu.

## Buchungen anzeigen

![Anzeige T-Konten: links Soll, rechts Haben, die Nummer öffnet die Belege der Buchung (Beispiel mit erfundenen Namen, Beträge verfremdet)](bilder/fi-t-konten.png)

1. Wähle unter **Buchungszeitraum** einen festen Zeitraum, z. B. **Aktueller Monat**, **Vorheriges Quartal** oder **Vor 1 Jahr**. Für einen beliebigen Zeitraum wählst du **– Freie Eingabe –** und trägst daneben **Von – Bis** ein.
2. Wähle das **Konto**. Du kannst nach Nummer oder Namen suchen; mit **Alle Konten** siehst du alle Buchungen des Zeitraums.
3. Klicke auf **Go**.

Rechts oben erscheinen die Kennzahlen des Kontos:

- **Geldkonten** (Bank, Kasse, Darlehen): **Jahresanfang** mit dem Anfangsbestand des Jahres und **Saldo aktuell** mit dem Stand zum letzten Buchungstag. In der Tabelle steht in jeder Tageszeile der **Saldo** am Ende des Tages.
- **Alle anderen Konten** (Erlöse, Aufwand, Anlagen): **Summe im Zeitraum**. In der Tageszeile steht die laufende **Summe**.

Zeitraum, Konto, Filter und Anzeige bleiben erhalten, wenn du die Seite verlässt und zurückkommst. Als Ansicht gespeichert, stehen sie dir jederzeit wieder zur Verfügung – siehe [Bedienung](kapitel:tco-bedienung).

### Filter und Anzeige

- **Alle**, **Ohne Belege**, **Mit Belegen**: zeigt alle Buchungen oder nur die, an denen noch kein bzw. schon ein Paperless-Beleg hängt. Die Zahl in Klammern ist die Anzahl. **Ohne Belege** ist deine Liste offener Arbeit.
- **Liste** zeigt die Buchungen als Tabelle, **T-Konten** zeigt dieselben Buchungen als T-Konten: je beteiligtem Konto links Soll, rechts Haben, darunter die Summen und der Saldo. Ein Klick auf die Belegnummer öffnet die Belege der Buchung.
- Über den Spaltenkopf kannst du sortieren und filtern, mit dem Pfeil an der Tageszeile einen Tag zu- und aufklappen.

## Die Spalten der Tabelle

![Buchungen nach Tag gruppiert mit Beschreibung, Beleg, Betrag, Belegen aus Paperless und den Aktionen je Zeile (Beispiel mit erfundenen Namen, Beträge verfremdet)](bilder/fi-spalten.png)

| Spalte | Inhalt | Was du anklicken kannst |
| --- | --- | --- |
| **Datum** | Buchungstag; in der Tageszeile mit der Anzahl der Buchungen | Pfeil: Tag zu- oder aufklappen |
| **Beschreibung** | Buchungstext, höchstens 60 Zeichen sichtbar – den ganzen Text zeigt der Mauszeiger. Darunter Zusatzangaben (siehe unten) | Links unter dem Text |
| **Gegenkonto** | Konto, auf das die Gegenbuchung ging | Kontoname: **Beleg einer früheren Zahlung übernehmen** |
| **Beleg** | oben die interne Belegnummer, darunter **ext.** die Nummer aus dem Kontoauszug | – |
| **Betrag** | grün = Geld kommt herein bzw. Erlös, rot = Geld geht hinaus bzw. Aufwand; in der Tageszeile Saldo oder Summe | – |
| **Belege** | Büroklammer mit der Zahl der verknüpften Paperless-Dokumente: grün mit Beleg, rot ohne | Büroklammer: Belege ansehen · Symbol daneben: Beleg zuordnen · Datei auf die Spalte ziehen: ablegen und zuordnen |
| **Rechnung** | die Hallenrechnung(en) zur Zahlung, je Rechnung eine Zeile; bei mehr als zwei die erste und **+N weitere** | Rechnungsnummer: Zahlungen zur Rechnung · **+N weitere**: alle Rechnungen · Auswahl **Rechnung zuordnen …** |
| **Notiz** | Zahl der Notizen und die neueste Notiz | Notizsymbol: Notizen lesen und schreiben |
| (Symbole) | Aktionen zur Buchung, siehe Abschnitt „Aktionen einer Buchung“ | jedes Symbol, Beschreibung beim Darüberfahren mit der Maus |

Auf schmalen Rechnerbildschirmen fallen zuerst **Notiz**, dann **Rechnung** und **Gegenkonto** weg. Auf Handy und Tablet hochkant gibt es statt der Tabelle Karten (nächster Abschnitt).

### Auf dem Handy

![FI-Belege auf dem Handy: je Tag eine Zeile mit Saldo und „Zählen“, darunter je Buchung eine Karte mit Betrag, Beleg, Gegenkonto, Notiz, Rechnung und Knöpfen (Testdaten)](bilder/fi-belege-handy.png)

Auf Handy und Tablet hochkant zeigt die Liste jede Buchung als **Karte**, nach Tagen gruppiert, der neueste Tag oben. Du musst nicht mehr seitlich rollen.

- **Tageszeile**: Wochentag, Datum, Zahl der Buchungen und rechts **Saldo** (Geldkonten) bzw. **Summe**. Bei einem Kassenkonto steht dort auch **Zählen** für den Kassensturz zu diesem Tag – bzw. **Gezählt**, wenn es zu dem Tag schon einen gibt.
- **Karte**: oben der Buchungstext und der Betrag (grün herein, rot hinaus), darunter interne und externe Belegnummer und das **Gegenkonto** (antippen: Beleg einer früheren Zahlung übernehmen). Es folgen die Zusatzangaben (Storno, Projekt, Gegenkontierungen), die Rechnung bzw. die Auswahl **Rechnung zuordnen …** und die neueste Notiz.
- **Knöpfe unten**: **n Belege** (grün mit, rot ohne Beleg) öffnet die Belege, daneben **Beleg zuordnen** und **Notizen** mit ihrer Zahl. Im Menü **…** stehen die übrigen Aktionen: T-Konten der Buchung, Beleg einer früheren Zahlung übernehmen, Mit Projekt verknüpfen und Stornieren.
- Es erscheinen zunächst 100 Buchungen; **Weitere anzeigen** am Ende lädt die nächsten.
- Im Kopf stehen am Handy nur **Manuelle Buchung**, **Kassensturz**, **Überweisung an Einreicher**, **Kontoblätter**, **Automatik** und die **Änderungshistorie**. Importieren, Geldkonto tauschen, Perioden und Trefferqualität findest du am Rechner oder Tablet.

Belege fotografierst du auf dem Handy im Dialog der Buchung (**n Belege**) mit **Scannen**. Dateien ziehen geht nur am Rechner. In der Anzeige **T-Konten** steht auf dem Handy das Datum kurz (TT.MM.) und der Buchungstext in einer eigenen Zeile darunter.

### Zusatzangaben unter der Beschreibung

- **n Gegenkontierungen · T-Konten**: Die Buchung ist auf mehrere Konten aufgeteilt (z. B. Hallenmiete und Winterhallenrunde). Der Link öffnet die Buchung als Buchungssatz: links alle Soll-, rechts alle Habenzeilen, oben die Kontrolle **Soll = Haben**.
- **storniert durch …** (rot): Die Buchung wurde storniert; dahinter die Nummer der Stornobuchung.
- **Storno zu …** (orange): Diese Buchung ist selbst die Stornobuchung.
- **Projekt: …**: Die Buchung gehört zu einem Projekt. Ein Klick öffnet die Projektzuordnung.
- Grauer Text: Hinweis zur Aufteilung, z. B. bei SumUp-Auszahlungen mit Gebühr.

### Rechnung nachträglich zuordnen

Bei Zahlungseingängen auf **Hallenmiete (8003)** oder **Sonstige Erlöse (8009)**, die noch keine Rechnung tragen, steht in der Spalte **Rechnung** die Auswahl **Rechnung zuordnen …** mit allen offenen Hallenrechnungen (Nummer, Kunde, offener Betrag).

1. Öffne die Auswahl in der Zeile der Zahlung.
2. Wähle die Rechnung. Die Rechnung gilt danach als bezahlt bzw. teilbezahlt.

Ist eine Zahlung auf mehrere Rechnungen aufgeteilt und noch Betrag ohne Rechnung übrig, steht dort **… · weitere zuordnen …**. Gutschriften auf andere Konten bieten keine Rechnung an.

## Aktionen einer Buchung

Am Rechner stehen die Aktionen als Symbole am Ende jeder Zeile. Fahre mit der Maus darüber, um die Beschreibung zu sehen. Symbole, die für eine Buchung nicht passen, bleiben frei, damit die übrigen untereinander stehen.

![Beleg einer früheren Zahlung übernehmen: Buchungen desselben Kontos der letzten 12 Monate zur Auswahl (Beispiel mit erfundenen Namen, Beträge verfremdet)](bilder/fi-fruehere-zahlung.png)

| Aktion | Wozu |
| --- | --- |
| **T-Konten der Buchung** | nur bei Buchungen mit mehreren Gegenkontierungen: zeigt den Buchungssatz |
| **Beleg einer früheren Zahlung übernehmen** | für wiederkehrende Zahlungen ohne eigenen Beleg (Telefon, Strom, Versicherung): verknüpft den Beleg einer früheren Buchung desselben Gegenkontos, z. B. den Vertrag |
| **Notizen** | Notizen zur Buchung lesen und schreiben (als Symbol nur, wenn die Spalte Notiz ausgeblendet ist) |
| **Mit Projekt verknüpfen** / **Projekt ändern** | ordnet die Buchung einem Projekt aus dem Haushaltsplan zu |
| **Kontierung ändern** | Gegenkonten ergänzen, tauschen oder Beträge neu verteilen (eigenes Recht) |
| **Stornieren** | erzeugt eine Gegenbuchung; gesperrt, wenn die Buchung schon storniert, selbst ein Storno oder ihre Periode abgeschlossen ist |

**Beleg zuordnen** und **Belege anzeigen** findest du in der Spalte **Belege**. Auf Handy und Tablet hochkant stehen sie als Knöpfe unten in der Karte, die übrigen Aktionen im Menü **…** (siehe „Auf dem Handy“).

### Beleg einer früheren Zahlung übernehmen

1. Klicke auf das Symbol oder auf den Namen des **Gegenkontos**.
2. Der Dialog zeigt die Buchungen auf diesem Gegenkonto aus den letzten 12 Monaten. Vorgefiltert sind **Nur Buchungen mit Paperless-Beleg** und **Nur Buchungen mit identischem Betrag**; nimm die Haken heraus, wenn du nichts findest.
3. Klicke eine Buchung an; rechts erscheint ihr Beleg.
4. Klicke auf **Beleg verknüpfen**. Der Beleg hängt danach an beiden Buchungen.

### Notizen

Notizen sind kurze Vermerke zur Buchung (höchstens 255 Zeichen), z. B. „Rückfrage beim Mitglied“. Jede Notiz zeigt, wer sie wann geschrieben hat. Löschen kannst du nur deine eigenen. Notizen sind auch in abgeschlossenen Perioden möglich.

### Mit Projekt verknüpfen

1. Wähle **Mit Projekt verknüpfen**.
2. Suche das **Projekt** und klicke auf **Verknüpfen**.

Die Zahlung erscheint dann im Projekt unter „Zahlungen und Rechnungen“ und im Projektbericht. Die Verknüpfung gilt für die ganze Buchung. Mit **Verknüpfung lösen** nimmst du sie zurück. Mehr dazu in [Haushalt und Projekte](kapitel:tco-haushalt-projekte).

### Kontierung ändern

Damit ergänzt du Gegenkonten an einer gebuchten Buchung, tauschst ein falsches Gegenkonto oder verteilst die Beträge neu. Ein Storno brauchst du dafür nicht. Du siehst die Funktion nur mit dem Recht *Kontierung gebuchter FI-Belege ändern*.

![Dialog „Kontierung ändern“: links die Positionen mit Gegenkonto, Betrag und Text, rechts der Beleg, unten der offene Rest (Testdaten)](bilder/fi-kontierung.png)

1. Öffne die Buchung und wähle beim Gegenkonto **Kontierung ändern**. Ist die Buchung unvollständig, steht dort **Kontierung ergänzen**. In der bisherigen Ansicht findest du **Kontierung ändern** in den Aktionen der Zeile.
2. Ändere Gegenkonto, Betrag oder Text. **Weitere Position** fügt ein Gegenkonto hinzu und schlägt den offenen Rest als Betrag vor. Das Kreuz entfernt eine Position.
3. Unten links steht, wie viel noch **offen** oder **zu viel verteilt** ist. Erst bei **Soll = Haben** kannst du speichern.
4. Trage den **Grund** ein. Er ist Pflicht.
5. Klicke auf **Speichern**.

Beträge gibst du ohne Vorzeichen ein. Ein Minus steht nur vor Teilen, die gegen die Buchung laufen, z. B. einer Gebühr.

**Was fest bleibt:** Datum, Betrag, Belegnummer und Geldkonto. Auch Positionen mit einer Hallenrechnung oder einer Zuwendungsbestätigung sind fest; die übrigen Positionen kannst du ändern. Ein Geldkonto lässt sich nicht als Gegenkonto wählen.

**Was gesperrt ist:** Buchungen in abgeschlossenen Perioden, stornierte Buchungen und Stornos, Umbuchungen zwischen Geldkonten, Sollstellungen, Rücklastschriften und Buchungen mit Online-Zahlungen. Der Dialog nennt den Grund.

**SumUp-Auszahlung korrigieren:** Auszahlungen, die Posten auf 1360 ausgleichen, sind gesperrt. Storniere sie und buche den Umsatz neu. Ältere Auszahlungen, die nur Kartenzahlungen der Theke direkt auf 8005 enthalten, kannst du hier ändern. Trage bei den Clubheimerträgen (8005) den Umsatz ein und bei den Kosten des Geldverkehrs (4970) die Gebühr mit Minus. Beispiel: Umsatz 11,00 €, Gebühr 0,15 €, Auszahlung 10,85 € ergibt 8005 mit 11,00 und 4970 mit −0,15.

> Der Grund steht danach als Notiz an der Buchung. Alte und neue Werte mit Name und Zeitpunkt findest du in der **Änderungshistorie**.

### Stornieren

1. Wähle **Stornieren**.
2. Gib einen **Stornogrund** ein, z. B. „Doppelbuchung“ oder „falsches Gegenkonto“. Er ist Pflicht.
3. Klicke auf **Stornieren**.

Das Portal bucht alle Positionen der Buchung mit gleichem Datum und Betrag zurück (Soll und Haben getauscht). Der Grund steht als Notiz an beiden Buchungen. War die Zahlung einer Rechnung zugeordnet, ist die Rechnung danach wieder offen. Die richtige Buchung erfasst du anschließend neu.

> Eine Buchung, die gerade jemand anders bearbeitet, ist für dich gesperrt. Der Dialog sagt dir, wer sie geöffnet hat.

## Belege aus Paperless

![Dialog „Belege zu Buchung“: Paperless-Dokumente der Buchung mit Notizen, Beleg zuordnen oder entfernen (Beispiel mit erfundenen Namen, Vorschau ausgeblendet)](bilder/fi-belege-dialog.png)

### Belege ansehen

Ein Klick auf die **Büroklammer** öffnet **Belege zu Buchung …**: links die Buchung mit ihrem **T-Konto**, die Liste der Paperless-Dokumente, verknüpfte Objekte (z. B. eine Schadensmeldung) und die Notizen des Dokuments in Paperless mit **In Paperless öffnen**, rechts die Vorschau des gewählten Dokuments. Auf dem Handy steht alles untereinander, die Vorschau unten.

Das **T-Konto** zeigt, wie die Buchung gebucht ist: links die Konten im **Soll**, rechts die Konten im **Haben**, je Konto der Betrag. So vergleichst du Beleg und Kontierung, ohne den Dialog zu wechseln. Ist die Buchung auf mehrere Konten aufgeteilt, steht jedes Konto mit seinem Teilbetrag und, wenn er abweicht, mit eigenem Text da. Sind Soll und Haben nicht gleich hoch, erscheint darunter ein roter Hinweis.

![Belegdialog auf dem Handy: unter der Buchung das T-Konto mit Soll und Haben, darunter die Paperless-Dokumente (Testdaten)](bilder/fi-belege-dialog-tkonto.png)

### Beleg zuordnen

1. Klicke auf das Symbol neben der Büroklammer (oder im Belegdialog auf **Beleg zuordnen**).
2. Der Dialog listet alle Paperless-Dokumente, die noch keiner Buchung zugeordnet sind. Suche nach Titel oder Korrespondent oder gib die **Paperless-Dokument-ID** ein und klicke **Per ID hinzufügen** – so findest du auch Dokumente, die schon zugeordnet sind (z. B. ein Vertrag).
3. Klicke eine Zeile an, um rechts die Vorschau zu sehen, und setze den Haken bei den passenden Dokumenten.
4. Klicke auf **Zuordnen**.

Haben mehrere Buchungen am selben Tag dieselbe externe Belegnummer (Sammelbeleg), wird der Beleg allen zugleich zugeordnet.

### Datei oder Bildschirmfoto direkt ablegen

- **Datei auf die Spalte Belege ziehen**: Die Datei wird in Paperless abgelegt und gleich dieser Buchung zugeordnet.
- **Strg+V im geöffneten Belegdialog**: Ein Bildschirmfoto aus der Zwischenablage wird abgelegt und der Buchung zugeordnet.
- **Strg+V auf der Seite, ohne Buchung**: Es entsteht ein offener Beleg, den der Bankimport später als Vorschlag anbietet.
- **Scannen im Belegdialog** (unten neben **Beleg zuordnen**): Seiten mit der Kamera fotografieren, gerade ziehen und als ein PDF ablegen. Am Handy öffnet sich sofort die Kamera. Das PDF geht nach Paperless und hängt gleich an dieser Buchung.

### Beleg von der Buchung entfernen

Im Belegdialog: Dokument wählen, **Beleg … von der Buchung entfernen**, Begründung eingeben. Das darf nur, wer das Recht dazu hat (in der Regel der Kassenwart). Einen Beleg, den du selbst gerade abgelegt hast, kannst du in den ersten 15 Minuten mit **Rückgängig** wieder lösen.

## Kontoauszug importieren (Importieren)

Für Konten mit Bankdatei, z. B. das Vereinskonto 1200.

![Bankimport, Schritt 1: Konto wählen und die CSV-Datei ablegen](bilder/fi-bankimport.png)

1. Exportiere die Umsätze im Online-Banking als CSV, als **camt** (camt.052 oder camt.053, eine XML-Datei oder mehrere als ZIP) oder als **MT940**.
2. Klicke auf **Importieren** und wähle das **Konto (FI)**.
3. Ziehe die Datei in das Feld **Bankdatei (CSV, camt oder MT940) hier ablegen** oder klicke hinein, um sie auszuwählen. Das Format erkennt das Portal selbst.
4. Oben stehen jetzt **Umsätze** (wie viele neu, wie viele schon gebucht), **Endsaldo Bank** (bei camt und MT940 der Schlusssaldo des Auszugs), **Saldo lt. FI inkl. ausgewählter Umsätze** und die **Differenz zur Bank**. Ist alles gebucht, muss die Differenz null sein.
5. Prüfe jeden neuen Umsatz (siehe unten) und klicke auf **Ausgewählte Umsätze buchen**. Mit **Nur sichere Treffer buchen** buchst du zuerst alle eindeutigen Zahlungseingänge auf einmal; der Dialog bleibt für den Rest offen.

Ist die **Automatik** eingeschaltet (siehe unten), entfällt dieser Klick: Die sicheren Treffer sind schon beim Ablegen der Datei gebucht, und du siehst nur noch, was du prüfen musst.

Der Dialog führt dich in vier Schritten: **Quelle wählen** (Konto und Datei), **Prüfen** (Vorschläge kontrollieren), **Übernehmen** (buchen) und **Protokoll** (was gebucht wurde).

Jeder neue Umsatz ist eine Karte mit Haken, Datum, Zahler und Verwendungszweck, **Buchungstext**, **Notiz (optional)**, Betrag, Kontierung und Beleg. Der farbige Rand zeigt den Stand: grün = vollständig kontiert, blau = aus einer früheren Buchung vorgeschlagen, orange = Gegenkonto fehlt. Mit **Bereits gebuchte Umsätze einblenden** siehst du auch die schon gebuchten (grau).

### Was das Portal vorschlägt

- **Hallenrechnung**: Steht die Rechnungsnummer im Verwendungszweck oder passt der Betrag genau zu einer offenen Rechnung, wird die Zahlung je Erlöskonto der Rechnung aufgeteilt und die Rechnung beim Buchen ausgeglichen. Das Rechnungs-PDF ist als Beleg vorgeschlagen (**Vorschlag …** am Belegknopf).
- **Sollstellung**: Lastschrifteinzüge werden dem Lauf der Sollstellung zugeordnet und je Position auf die Erlöskonten verteilt. Passt die Summe nicht, steht dort „Rücklastschrift?“. Von Hand wählst du einen Lauf über **Sollstellung zuordnen …**. Siehe [Beiträge und Sollstellung](kapitel:tco-beitraege-sollstellung).
- **Rücklastschrift**: Erlös und Bankgebühr werden zurückgebucht, die Rechnung ist danach wieder offen – bitte neu versenden.
- **Zahler über die IBAN**: Gehört die IBAN des Zahlers einem Mitglied oder Hallennutzer, steht unter dem Umsatz „Zahler über IBAN erkannt: …“ mit seinen offenen Posten (Hallenrechnungen und Verzehr, auch die der Personen, für die er zahlt). Passt der Betrag zu einer offenen Hallenrechnung oder zur Summe mehrerer, schlägt das Portal sie vor – auch ohne Rechnungsnummer im Verwendungszweck. Bei mehreren Rechnungen gibt es je Rechnung eine Position.
- **Frühere Buchungen**: Für bekannte Zahler schlägt das Portal Gegenkonto, Text und Beleg aus der letzten passenden Buchung vor – zuerst über die IBAN des Zahlers („Historie (IBAN)“), sonst über den Namen.
- **Beleg zum Umsatz** – in dieser Reihenfolge:
  1. **Rechnungs-PDF**, wenn der Umsatz eine Hallenrechnung bezahlt.
  2. **Merkposten**: eine Rechnung, für die du im [Zahlungslauf](kapitel:tco-zahlungslauf) unter **Offene Rechnungen** *Lastschrift* gewählt hast. Weicht der abgebuchte Betrag ab, steht der erwartete Betrag dabei.
  3. **Offener Beleg mit gleichem Betrag**: ein noch nicht zugeordneter Beleg in Paperless, dessen Betrag genau stimmt und dessen Datum bis zu 60 Tage vor oder 10 Tage nach dem Umsatz liegt (z. B. der Monatsnachweis eines Trainers). Er wird nur vorgeschlagen, wenn genau einer passt.
  4. **Dauerbeleg** (Vertrag, Versicherungsschein): ein Beleg, der schon an mindestens zwei früheren Buchungen desselben Zahlers in verschiedenen Monaten hängt, zuletzt innerhalb der letzten 13 Monate. Stornierte Buchungen zählen dabei nicht. Ein Monatsnachweis, der storniert und neu gebucht oder im selben Monat auf zwei Buchungen verteilt wurde, gilt deshalb nicht als Dauerbeleg.

Die IBAN des Zahlers wird an der Buchung gespeichert, damit spätere Importe sie wiedererkennen. Ohne die Berechtigung „Bankdaten im Klartext anzeigen“ siehst du sie nur maskiert; sie wird dann nicht gespeichert.

Jede Zuordnung kannst du mit **Zuordnung aufheben** zurücknehmen.

> **camt und MT940:** Vorgemerkte Umsätze (noch nicht gebucht) übernimmt das Portal nicht; ein Hinweis nennt ihre Anzahl. Liest du mehrere Tagesauszüge oder überlappende Zeiträume ein, fallen doppelte Umsätze heraus. Die SEPA-Referenzen (EREF, MREF, CRED) hängt das Portal wie im CSV-Export an den Verwendungszweck, damit Rücklastschriften erkannt werden.

### Kontierung ändern und aufteilen

- **Gegenkonto wählen …**: Konto per Nummer oder Name suchen. Konten, die im Jahr nicht in Verwendung sind, werden rot markiert.
- **Aufteilen** bzw. **Weitere Position**: verteilt den Umsatz auf mehrere Konten, je Position mit Betrag und Text. Die erste Position nimmt den Rest auf.
- **SumUp-Auszahlungen**: Das Portal sucht die Auszahlung, die SumUp bis zu 7 Tage vorher gemeldet hat und deren Summe zur Gutschrift passt, und teilt sie auf: **je Zahlung eine eigene Zeile auf dem Verrechnungskonto** (1360) mit Referenz TCO-OZ-… oder TCO-KL-… und, wenn es eine gibt, der Rechnungsnummer, zuletzt die Gebühren (Vorgabe 4970) als positiver Betrag. Das Portal rechnet Einzahlung = Zahlungen − Gebühr. Kennt es eine Zahlung nicht, z. B. über einen Zahlungslink, steht sie in einer Zeile auf dem Theke-Konto (Vorgabe 8005).
  - **Noch nicht auf 1360 gebucht?** Dann steht im Hinweis „wird beim Buchen auf dem Verrechnungskonto nachgeholt“. Du musst nichts weiter tun, die Meldung nach dem Buchen nennt den zusätzlichen Beleg.
  - **Erstattungen:** Eine bei SumUp erstattete Zahlung steht als eigene Zeile auf 1360 und wird abgezogen. Den Erlös nimmt das Portal mit einem eigenen Beleg auf dem ursprünglichen Konto zurück. Storniere die ursprüngliche Buchung nicht zusätzlich. Steht im Hinweis „Abzüge … bitte prüfen“, kennt das Portal die ursprüngliche Zahlung nicht.
  - **Storno der Auszahlung:** Die Rechnungen bleiben bezahlt, die Posten auf 1360 sind wieder offen.
  - **Auszahlung nicht gefunden:** Hat das Portal die Auszahlung noch nicht von SumUp abgeholt, schlägt es alle offenen Zahlungen bis zum Vortag vor. Ein kleiner Rest ist die Gebühr. Sind deutlich mehr Zahlungen offen als Geld angekommen ist, steht der ganze Betrag in einer Zeile auf 1360. Hol dann in **Onlinezahlungen** zuerst mit **Von SumUp abholen** die Auszahlung und lies die Umsätze neu ein.
  - Die PDFs aller enthaltenen Rechnungen hängen auch an der Auszahlung. Die Konten stehen in **Einstellungen → Kontenfindung**.
- **Rückfrage zur SumUp-Gebühr**: Ins Gebührenfeld gehören die **Bearbeitungsgebühren** aus dem Zahlungsbericht, nicht der Umsatz. Ist die Gebühr höher als 5 % vom Umsatz, fragt das Portal nach. Korrigiere den Betrag oder setze den Haken **Die Gebühr stimmt trotzdem**; vorher lässt sich der Umsatz nicht buchen.

  ![Rückfrage bei zu hoher SumUp-Gebühr: Im Gebührenfeld steht der Umsatz, das Portal bittet um Korrektur (Testdaten)](bilder/fi-sumup-gebuehr.png)
- **Hallenrechnung wählen …**: an Positionen auf 8003 und 8009. Der Rechnungsbezug bleibt stehen, auch wenn du das Konto änderst, bis du **keine Hallenrechnung** wählst.
- **Beleg**: öffnet die Belegauswahl. Du kannst eine Datei auch direkt auf die Karte ziehen; sie wird beim Buchen zugeordnet. Ein Beleg, den du schon bei einem anderen Umsatz gewählt hast, wird nicht noch einmal angeboten.

## Umsätze direkt von der Bank abrufen (FinTS)

Statt die Umsätze im Online-Banking zu exportieren, kann das Portal sie selbst bei der Bank abholen – über **FinTS**, den Zugang, den auch Banking-Programme nutzen. Einmal eingerichtet, holt es jede Nacht die neuen Umsätze und, wenn die Bank sie anbietet, die PDF-Kontoauszüge (die landen in Paperless). Beim Abruf selbst wird nichts gebucht: Die Umsätze warten im Bankimport auf dich – bis auf die sicheren Treffer, wenn die Automatik eingeschaltet ist.

![Bankimport mit abgerufenen Umsätzen: Knöpfe „Von der Bank abrufen“, „Abgerufene laden“, „Bankzugang“, Ergebnis des Abrufs und Endsaldo der Bank (Testdaten)](bilder/fi-bank-abruf.png)

1. Klicke auf **Importieren** und wähle das **Konto (FI)**.
2. Unter dem Ablagefeld stehen **Umsätze ab** (Vorgabe: die letzten 30 Tage), **Von der Bank abrufen**, **Abgerufene laden** und **Bankzugang**.
3. **Von der Bank abrufen** meldet sich bei der Bank an und holt die neuen Umsätze. Ist keine PIN gespeichert, fragt das Portal danach. Verlangt die Bank eine Freigabe, erscheint der Freigabe-Dialog (siehe unten).
4. Danach stehen die Umsätze wie bei einer Datei im Dialog – mit Vorschlägen, **Endsaldo Bank** und **Differenz zur Bank**. Weiter wie oben ab Schritt 5.

**Abgerufene laden** zeigt die schon abgerufenen Umsätze (z. B. vom nächtlichen Abruf), ohne die Bank zu fragen. Gehört das FI-Konto noch zu keiner IBAN, wählst du einmal das **Bankkonto**; beim Buchen merkt sich das Portal die Verbindung.

### Freigabe (TAN) und PIN

![Freigabe-Dialog: Das Portal wartet auf die Bestätigung in der SecureGo-plus-App und fragt selbst nach (Testdaten)](bilder/fi-bank-freigabe.png)

- **PIN**: Nur wenn sie am Bankzugang nicht gespeichert ist. Sie wird für diesen einen Vorgang benutzt und nicht gespeichert.
- **Freigabe in der App** (z. B. SecureGo plus): Bestätige in der App auf deinem Handy. Der Dialog prüft alle paar Sekunden selbst nach; **Ich habe freigegeben** fragt sofort nach.
- **TAN-Eingabe** (andere Verfahren): TAN eintippen, **Weiter**.
- **Abbrechen** beendet den Vorgang; an die Bank geht dann nichts weiter. Nach fünf Minuten ohne Antwort bricht das Portal von selbst ab.

Banken verlangen die Freigabe beim Anmelden nur ab und zu (etwa alle 90 bis 180 Tage). Dazwischen läuft der Abruf ohne Rückfrage.

### Bankzugang einrichten

![Bankzugang: Bank, PIN gespeichert oder nicht, letzter Abruf, letzte Freigabe, TAN-Verfahren und -Gerät, Konten mit FI-Konto, „Neu einrichten“ und „Jetzt abrufen“ (Testdaten)](bilder/fi-bankzugang.png)

1. Ein Administrator trägt unter **Administration → Schnittstellen → Bank (FinTS)** die Adresse der Bank, die Bankleitzahl, den Anmeldenamen (VR-NetKey oder Alias), die **FinTS-Produkt-ID** des Vereins und – wenn der nächtliche Abruf laufen soll – die PIN ein (siehe [Anhang: Schnittstellen](kapitel:tco-anhang-schnittstellen)).
2. Im Bankimport auf **Bankzugang** → **Einrichten**. Das Portal meldet sich an, wählt das TAN-Verfahren (bevorzugt die Freigabe in der App), fragt bei Bedarf nach dem **TAN-Medium** (bei SecureGo plus der Name deines Geräts) und übernimmt die Konten.
3. Der Bankzugang zeigt danach Bank, **Letzter Abruf**, **Letzte Freigabe (TAN)**, ob **Aufträge senden** eingeschaltet ist, und je Konto, was die Bank anbietet (Umsätze, PDF-Auszüge, Sammelüberweisung, Sammellastschrift).

Anderes TAN-Verfahren oder neues Handy: Verfahren bzw. Gerät ändern und **Speichern**, oder **Neu einrichten**.

## Manuelle Buchung

Für die Kasse und Konten ohne Bankdatei (z. B. Sparkasse) und für Umbuchungen zwischen Geldkonten.

![Manuelle Buchung: eine Kasseneinnahme mit Gegenkonto, noch nicht gebucht (Beispiel, Beträge verfremdet)](bilder/fi-manuelle-buchung.png)

1. Klicke auf **Manuelle Buchung** und wähle das **Konto (FI)**, z. B. 1000 Kasse. Oben siehst du den **Kontostand aktuell** und den **Kontostand neu inkl. erfasster Buchungen**.
2. Trage **Datum**, **Buchungstext** und den Betrag ein: **+** für Einzahlung, **−** für Auszahlung (z. B. „-25,50“).
3. Wähle das **Gegenkonto**. Für eine Umbuchung, z. B. Kasse an Bank, wählst du das andere Geldkonto als Gegenkonto.
4. Ordne über **Beleg** den Kassenbeleg zu oder ziehe die Datei auf die Karte.
5. Weitere Buchungen erfasst du mit **Weitere Buchung** oder **Kopieren** (übernimmt Text und Kontierung). **Entfernen** löscht eine noch nicht gebuchte Karte.
6. Klicke auf **Erfasste Buchungen buchen**.

**Kasseneinzahlung mit mehreren Zielkonten**: Klicke auf **Aufteilen** und erfasse je Zielkonto eine Position. Mit **Betrag aus Positionen** ergibt sich der Gesamtbetrag aus der Summe der Positionen, statt dass du ihn vorgibst; **Summenmodus aus** schaltet zurück.

> Welche Konten für Bankimport und manuelle Buchung erlaubt sind, steht unter **Administration → Einstellungen → TC Oberthal → Finanzen → Konten und Bank**. Fehlt ein Konto, sagt dir der Dialog das.

### Aus Zetteln übernehmen

Mit dieser Funktion erstellst du die **Clubhausabrechnung**. Du gibst Summenzettel, einzelne Zettel und Bons dazu. Die KI liest sie und ordnet zu, das Portal rechnet, du prüfst. Danach bucht das Portal und legt ein PDF mit allen Belegen ab.

![Aus Zetteln übernehmen: frühere Abrechnung zum Vergleich wählen, Zettel ablegen oder aus Paperless wählen (Testdaten)](bilder/fi-zettel-quelle.png)

1. Klicke auf **Manuelle Buchung**, wähle die Kasse und dann **Aus Zetteln übernehmen**.
2. Prüfe unter **Zum Vergleich**, ob die letzte Abrechnung angehakt ist. Damit findet die KI Ausgaben, die schon einmal abgerechnet wurden. Du kannst bis zu drei frühere Abrechnungen wählen.
3. Gib die Belege dazu, am besten alle auf einmal:
   - Fotos oder PDF in das Feld ziehen oder auswählen, am Handy mit **Scannen**. Die Datei landet in Paperless.
   - **Aus Paperless wählen**, wenn das Dokument dort schon liegt.
   - **Text einfügen** ohne KI: je Zeile eine Auslage mit dem Betrag am Ende, z. B. „14.09. Vorstandssitzung 24,60“, oder Spalten aus Excel.
4. Kläre die gelben Stellen. Oben steht, was noch fehlt. Ein Klick darauf springt zur Stelle.
5. Fülle **Geld und Kasse** aus.
6. Vergleiche die Positionen mit den Belegen, hake die Bestätigung an und klicke auf **Abrechnung buchen**.

![Abrechnung prüfen: links das Dokument, rechts die Positionen mit Betrag, Konto und Status, gelb die offenen Stellen (Testdaten)](bilder/fi-zettel-pruefen.png)

**Positionen prüfen**

Die Zeilen der Summenzettel sind die Positionen. Einzelne Zettel und Bons belegen sie nur und werden nicht zusätzlich gebucht. Unter jeder Position stehen Datum, Rechnung und Nachweis. **Beleg 1**, **Beleg 2** usw. öffnen das passende Dokument.

- **verrechnen**: Die Ausgabe zählt.
- **doppelt, abziehen**: Sie wurde schon einmal abgerechnet. Der Grund und die frühere Stelle stehen darunter.
- **unklar**: Hier musst du entscheiden, vorher kannst du nicht buchen. Meist steht eine **Rückfrage** dabei. Ist sie beantwortet, klicke auf **Geklärt**. Offene Rückfragen kommen in die Notiz.
- **Schlecht lesbar**: Ändere den Betrag oder klicke auf **… stimmt so**.
- **Strichliste ohne Betrag**: Das Portal nennt den Preis aus der Preisliste des Clubhauses. Den Betrag trägst du selbst ein.
- Hat sich jemand auf dem Zettel verrechnet, zeigt das Portal beide Summen und nimmt die richtige.

**Geld und Kasse**

- **Bar übergeben**: das Bargeld, das du bekommen hast.
- **Wurden die Ausgaben zusätzlich zum Bargeld verrechnet?** Bei **Ja** waren die Ausgaben vom Bargeld schon abgezogen. Die Einnahme ist dann Bargeld plus Ausgaben. Bei **Nein** sind sie noch zu erstatten, und es wird nur die Einnahme gebucht. Hast du sie schon aus der Kasse erstattet, hake das an, dann werden die Ausgaben mitgebucht.
- **Kassenbestand**: kommt aus dem letzten Kassensturz. Daraus und aus den Buchungen seither errechnet das Portal den **Sollbestand**.
- **Bankeinzahlung**: Wähle die Einzahlung aus, wenn sie schon gebucht ist. Sie wird dann nur angezeigt. Mit **noch nicht gebucht, jetzt mitbuchen** bucht das Portal sie mit. Buche sie dann im Bankimport nicht noch einmal.

![Geld und Kasse ausgefüllt, darunter Ergebnis, Sollbestand und Buchungssätze (Testdaten)](bilder/fi-zettel-buchungen.png)

**Nach dem Buchen**

- Gebucht sind die Clubhauseinnahme und die Ausgaben mit einer Zeile je Konto, bei Bedarf auch die Bankeinzahlung. Alles wird zusammen gebucht oder nichts.
- An der ersten Buchung steht eine **Notiz** mit der Kurzfassung: Rechnung, Abzüge, fehlende Belege und offene Fragen.
- In Paperless entsteht eine **neue Version des ersten Dokuments**: vorn der Bericht im Vereinslayout, dahinter alle Belege auf A4 mit „Beleg 1“, „Beleg 2“ usw. Bei doppelten Ausgaben hängt auch die Seite der früheren Abrechnung an. Die bisherige Version bleibt erhalten.
- Aus **Text einfügen** ohne Dokument entsteht kein PDF.

![Das PDF der Abrechnung: Ergebnis, Einzelposten und Kassenabgleich im Vereinslayout (Testdaten)](bilder/fi-zettel-pdf.png)

Mit **Weitere Zettel** reichst du etwas nach. Alle Dokumente werden dann zusammen neu gelesen, und deine Änderungen an gelesenen Positionen gehen verloren. Hängt ein Dokument schon an einer Buchung, warnt dich das Portal, damit du nichts doppelt buchst. Zum Prüfen kannst du es trotzdem lesen: Seine eigenen Buchungen gelten dann nicht als doppelt. Hake dafür unter **Zum Vergleich** die Abrechnung davor an.

![Am Handy: oben die offenen Stellen, darunter die Positionen als Karten (Testdaten)](bilder/fi-zettel-handy.png)

> Zum Lesen gehen die Belege, die gewählten früheren Abrechnungen und die Kassenausgaben der letzten 12 Monate mit Text an die Claude-API von Anthropic. Das kostet vom API-Guthaben des Portals. Steht im Dialog „noch nicht eingerichtet“, fehlt der Schlüssel im Portal-Container. **Text einfügen** geht auch dann.

## Kassensturz (Bargeld der Kasse zählen)

Mit dem Kassensturz zählst du das Bargeld der Vereinskasse (Konto 1000) und vergleichst es mit dem Bestand, den die Buchhaltung zum Stichtag ausweist. Die Zählhilfe ist dieselbe wie beim Kassensturz an der [Theke](kapitel:tco-theke), hier aber mit jeder Münze einzeln.

![Kassensturz: links die Zählliste nach Scheinen und Münzen, rechts Buchbestand, Gezählt, Differenz mit Grund, gezählt von und Zeuge (Testdaten)](bilder/fi-kassensturz.png)

1. Klicke auf **Kassensturz**. Der Dialog öffnet sich für Konto 1000 (oder das gewählte Kassenkonto, wenn mehrere freigegeben sind).
2. Prüfe den **Stichtag** (vorbelegt mit heute). **Buchbestand laut FI** zeigt den Bestand zum Ende des Stichtags und die letzte Buchung davor.
3. Trage unter **Bargeld zählen** je Schein und Münze die **Anzahl** ein: eintippen oder mit **−** (links) und **+** (rechts) neben dem Feld um eins senken bzw. erhöhen – praktisch am Handy, Stück für Stück beim Zählen. Gibt es schon einen Kassensturz mit Zählliste, sind die Anzahlen der **letzten Zählung vorgeschlagen** (Hinweis über der Liste mit Datum und Betrag): Zähle nach und ändere nur die Anzahlen, die nicht mehr stimmen. **Liste leeren** beginnt mit einer leeren Liste. Daneben erscheint der Betrag der Zeile, unten die Summe **Gezählt**. Mit **Nur Summe eingeben** trägst du stattdessen nur den Gesamtbetrag ein, **Nach Scheinen und Münzen** schaltet zurück.

   ![Kassensturz am Handy: je Schein und Münze Minus, Anzahl, Plus und der Betrag der Zeile (Testdaten)](bilder/fi-kassensturz-handy.png)
4. Rechts steht die **Differenz**: grün **stimmt** oder der Betrag, um den die Kasse vom Buchbestand abweicht (+ = mehr Geld in der Kasse als gebucht). Bei einer Differenz ist **Grund / Bemerkung** Pflicht.
5. **Gezählt von** ist mit deinem Namen vorbelegt. Unter **Zeuge** trägst du ein, wer beim Zählen dabei war (freiwillig, empfohlen nach dem Vier-Augen-Prinzip).
6. Klicke auf **Kassensturz speichern**.

![Vorschlag aus der letzten Zählung: die Anzahlen sind eingetragen und lassen sich ändern (Testdaten)](bilder/fi-kassensturz-vorschlag.png)

**Zu einem bestimmten Tag zählen:** Wähle oben das Konto 1000 und klicke auf **Go**. In jeder Tageszeile steht neben dem **Saldo** der Knopf **Zählen**. Er öffnet den Kassensturz mit diesem Tag als Stichtag. So vergleichst du das gezählte Geld direkt mit dem Saldo des Tages, auch wenn du nicht am Tag einer Buchung zählst. Im Dialog kannst du den **Stichtag** jederzeit auf einen anderen Tag ändern.

**Schon gezählt?** Gibt es zu einem Tag bereits einen Kassensturz, steht in der Tageszeile statt **Zählen** der Hinweis **Gezählt**:

- **grün mit Haken**: Die Kasse stimmte bei der Zählung mit dem Buchbestand überein, und der Saldo des Tages ist seitdem unverändert.
- **orange mit Warnsymbol**: Bei der Zählung gab es eine Differenz – oder zu diesem Tag wurde nach der Zählung noch gebucht bzw. storniert, sodass der Saldo heute ein anderer ist als beim Zählen. Prüfe dann, ob ein neuer Kassensturz nötig ist.

Fährst du mit der Maus über den Hinweis, siehst du Betrag, wer gezählt hat, Zeuge, Differenz mit Grund und gegebenenfalls den geänderten Saldo. Gibt es mehrere Kassenstürze zum selben Tag, zählt der zuletzt gespeicherte. Ein Klick öffnet den Kassensturz mit den früheren Zählungen (PDF, erneut zählen). Wer FI-Belege nur ansehen darf, sieht den Hinweis ebenfalls, aber ohne Knopf.

![Konto 1000: in jeder Tageszeile neben dem Saldo der Knopf „Zählen“ (Testdaten)](bilder/fi-kassensturz-tageszeile.png)

![Nach dem Speichern: Hinweis zur Differenz, Knopf „Differenz buchen“ und die früheren Kassenstürze (Testdaten)](bilder/fi-kassensturz-protokoll.png)

Gespeichert wird ein **Protokoll**, gebucht wird dabei nichts. Zugleich entsteht das Protokoll als **PDF im Vereinslayout**: jeder Schein und jede Münze mit Anzahl und Betrag, Buchbestand, Gezählt, Differenz, Grund, gezählt von, Zeuge und Unterschriftszeilen. Das PDF wird in **Paperless** abgelegt, mit dem Dokumenttyp **Kassensturz**. Damit erscheint es nicht als offener Beleg im Bankimport. In Paperless gilt es sofort als zugeordnet (Feld **SAP**), auch jede neue Fassung. Mit **PDF** öffnest du es. Ist Paperless gerade nicht erreichbar, bleibt der Kassensturz trotzdem gespeichert; ein Hinweis erscheint, und **In Paperless ablegen** holt die Ablage nach.

![Das Protokoll-PDF eines Kassensturzes im Vereinslayout (Testdaten)](bilder/fi-kassensturz-pdf.png)

 Unter **Frühere Kassenstürze** siehst du alle Protokolle des Kontos mit Stichtag, wer gezählt hat, Zeuge, Grund, gezähltem Betrag und Differenz. Ein Klick auf eine Zeile zeigt Buchbestand, wer es wann erfasst hat und die Stückelung (z. B. „2 × 100 € · 1 × 50 €“).

**Differenz ausgleichen:** Gibt es eine Differenz, klicke nach dem Speichern auf **Differenz buchen**. Alle Kassenstürze des Jahres sehen die Kassenprüfer außerdem in der [Kassenprüfung](kapitel:tco-abschluss-kassenpruefung). Es öffnet sich die **Manuelle Buchung** (siehe oben) mit Konto, Stichtag, dem Text „Kassendifferenz Kassensturz …“ und dem Betrag. Das Protokoll-PDF ist schon als **Beleg** angehängt. Du wählst nur noch das Gegenkonto (z. B. sonstige Aufwendungen oder Erträge) und klickst auf **Erfasste Buchungen buchen**. Danach stimmt der Buchbestand mit dem gezählten Geld überein.

![„Differenz buchen“ öffnet die manuelle Buchung vorbelegt; das Gegenkonto wählst du selbst (Testdaten)](bilder/fi-kassensturz-differenz.png)

### Gespeicherten Kassensturz korrigieren

Ein gespeicherter Kassensturz lässt sich nicht einfach überschreiben, denn sein PDF liegt schon in Paperless. Hast du dich verzählt oder etwas übersehen, öffnest du ihn kontrolliert mit einer Begründung:

1. Klicke nach dem Speichern auf **Korrigieren** – oder klappe unter **Frühere Kassenstürze** einen Kassensturz auf und klicke dort auf **Korrigieren**.
2. Schreibe unter **Begründung** kurz, warum korrigiert wird (Pflicht), z. B. „Beim Nachzählen 10-€-Schein in der Geldbombe gefunden“, und bestätige mit **Korrigieren**.

   ![Korrektur nur mit Begründung: Der Dialog nennt die neue Fassung und dass die bisherige erhalten bleibt (Testdaten)](bilder/fi-kassensturz-korrigieren.png)

3. Der Kassensturz öffnet sich mit allen bisherigen Anzahlen und der Überschrift **Kassensturz korrigieren – … · Fassung 2**. Konto und Stichtag bleiben fest; ändere die Anzahlen, Grund, gezählt von oder Zeuge.

   ![Korrektur: dieselbe Zählliste mit den bisherigen Anzahlen, Knopf „Korrektur speichern“ (Testdaten)](bilder/fi-kassensturz-korrektur.png)

4. Klicke auf **Korrektur speichern**.

Dabei entsteht eine **neue Fassung** (2, 3, …): Der Buchbestand wird neu ermittelt, die bisherige Fassung bleibt unverändert erhalten. Das PDF zeigt oben **Fassung n**, die Begründung mit Name und Zeit und unten die Tabelle **Frühere Fassungen**. In Paperless wird es als **neue Version desselben Dokuments** abgelegt (Versionshinweis „Fassung n: Begründung“) – frühere Versionen bleiben dort abrufbar, und eine Differenzbuchung, an der das PDF hängt, zeigt automatisch die neue Fassung. Unter **Frühere Kassenstürze** steht hinter dem Eintrag „· Fassung n“; aufgeklappt siehst du alle Fassungen mit Begründung.

![Das PDF einer korrigierten Fassung: Fassung 2 mit Begründung und Tabelle „Frühere Fassungen“ (Testdaten)](bilder/fi-kassensturz-fassung-pdf.png)

Wurde die Differenz schon gebucht, rechnet die Korrektur diese Buchung im Buchbestand mit; die neue **Differenz** ist dann nur noch der Rest, der zu buchen ist (im PDF „Differenz (noch zu buchen)“). Liegt der Stichtag in einer **abgeschlossenen Periode**, ist keine Korrektur mehr möglich – zähle dann neu zu einem aktuellen Stichtag.

> Den Kassensturz sehen und ausführen nur Personen, die in FI buchen dürfen. Er steht für Kassenkonten zur Verfügung, die unter **Kasse und Konten ohne Bankdatei** freigegeben und im Kontenstamm Geldkonten sind.

## Kontoblätter als PDF

Ein Kontoblatt zeigt alle Einzelposten eines Kontos nach Buchungsdatum, mit Gegenkonto und laufendem Saldo. Du bekommst es im Vereinslayout zum Drucken, Ablegen oder Weitergeben.

1. Klicke im Kopf auf **Kontoblätter**. In der neuen Ansicht steht der Eintrag **Kontoblätter als PDF** unter **Mehr**.
2. Wähle das **Geschäftsjahr** und unter **Zeitraum** einen Monat oder **Ganzes Jahr**.
3. Wähle unter **Konten** eines oder mehrere Konten. Lässt du das Feld leer, kommen alle Konten mit Buchungen in das PDF. Monat und Konto deiner Liste sind schon eingetragen.
4. Wähle die **Fassung** und klicke auf **PDF anzeigen**. Im PDF-Fenster kannst du drucken und herunterladen. Mit **Schließen** kommst du zur Auswahl zurück.

![Dialog Kontoblätter: Geschäftsjahr, Zeitraum, Konten und Fassung (Testdaten)](bilder/fi-kontoblatt-dialog.png)

| Fassung | Was sie zeigt | Gut für |
| --- | --- | --- |
| **Kompakt** | Hochformat, ein Betrag mit Plus oder Minus, Konten direkt untereinander | schneller Überblick, wenig Papier |
| **Ausführlich** | Querformat, Soll und Haben getrennt, Summe je Monat, bei aufgeteilten Buchungen jedes Gegenkonto mit Betrag (S = Soll, H = Haben), dazu ob ein Beleg vorhanden ist; jedes Konto beginnt auf einer neuen Seite | Kassenprüfung, Klärung einzelner Buchungen |

![Kontoblatt kompakt: Übersicht der Konten, darunter Kasse und Bank (Testdaten)](bilder/fi-kontoblatt-kompakt.png)

![Kontoblatt ausführlich: Soll, Haben, Saldo, Monatssummen und ein fehlender Beleg (Testdaten)](bilder/fi-kontoblatt-ausfuehrlich.png)

Bei mehreren Konten steht vorn eine **Übersicht** mit Anfang, Soll, Haben und Ende. Druckst du alle Konten, prüft sie auch, ob Soll und Haben gleich sind.

> Bank und Kasse beginnen mit ihrem **Anfangsbestand**. Einnahme- und Ausgabekonten fangen jedes Jahr bei null an; beim Monat steht dort der **Stand seit 01.01.** Bei Einnahmekonten erhöht eine Einnahme den Saldo, eine Erstattung mindert ihn.

## Teilzahlungen

Teilzahlungen stehen direkt in der Zeile mit der zugeordneten Rechnung: In der Spalte **Rechnung** steht unter der Rechnungsnummer **Teilzahlung · offen …** (orange), **Überzahlung …** (blau) oder **bezahlt in n Zahlungen** (grün); eine Rechnung, die mit einer einzigen Zahlung bezahlt ist, bleibt ohne Zusatz. Der Mauszeiger auf der Nummer zeigt Gesamtbetrag, gezahlt und Anzahl der Zahlungen. Ein Klick auf die Rechnungsnummer öffnet **Zahlungen zu Rechnung …** mit Kunde, Gesamtbetrag, gezahlt, offen (oder Überzahlung) und jeder einzelnen Zahlung mit Beleg, Datum und Text. Im Dialog wird nichts geändert; er hilft beim Nachfassen offener Beträge. Siehe auch [Rechnungen verwalten](kapitel:tco-hallenabrechnung).

![Teilzahlungen: eine Hallenrechnung mit fünf Zahlungen (Beispiel mit erfundenen Namen, Beträge verfremdet)](bilder/fi-teilzahlungen.png)

## Überweisung an Einreicher

Wenn ein Mitglied eine Auslage einreicht (z. B. Material für das Clubhaus), bekommt der Beleg in Paperless die Folgeaktion „Überweisung an Einreicher“.

![Überweisung an Einreicher: offene Belege mit Einreicher und Absprung zu Vorschau und QR-Code (Beispiel mit erfundenen Namen)](bilder/fi-ueberweisung.png)

1. Klicke auf **Überweisung an Einreicher**. Die Liste zeigt alle offenen Belege mit dieser Folgeaktion: Datum, Beleg, Titel, Korrespondent, Betrag, Einreicher, hochgeladen.
2. Klicke einen Beleg an oder auf **Vorschau und QR-Code**.
3. Links siehst du den Beleg, rechts **Einreicher**, **Mitglied**, **Empfänger** und **IBAN** aus dem Mitgliederstamm. Stimmt das Mitglied nicht, suche es in der Auswahl **Mitglied**.
4. Prüfe **Wert (Euro)** und **Verwendungszweck**. Nach einer Änderung klicke **QR-Code neu erzeugen**.
5. Scanne den QR-Code mit der Banking-App und führe die Überweisung aus. Neben dem Code steht genau, was er enthält. Die IBAN kannst du auch mit dem Kopiersymbol übernehmen.
6. Klicke auf **Überweisung bestätigen**. Der Beleg bekommt in Paperless den Status „gezahlt“ und verschwindet aus der Liste.

Mit **Zur Liste** gehst du zurück. Die Buchung selbst entsteht erst mit dem nächsten Kontoauszug im Bankimport; dort ist der Beleg dann vorgeschlagen.

```ablauf
Mitglied: Beleg hochladen
Kassenwart: Überweisung per QR-Code ausführen
Kassenwart: Überweisung bestätigen
Kassenwart: Kontoauszug importieren
```

## Geldkonto tauschen

Für den seltenen Fall, dass Buchungen auf dem falschen Geldkonto gelandet sind (z. B. Konto 1210 statt 1200). Nur mit eigenem Recht.

![Dialog „Geldkonto gebuchter Belege austauschen“ mit Warnhinweis, Suchfeldern, Belegliste und Bestätigung (Testdaten)](bilder/fi-geldkonto-tauschen.png)

1. Klicke auf **Geldkonto tauschen**.
2. Gib das **Bisherige Konto** ein, optional ein **Gegenkonto** und den Zeitraum **Datum von … bis**, und klicke **Belege suchen**.
3. Markiere die Belege (oder **alle markieren**) und gib das **Neue Geldkonto** ein.
4. Klicke auf **… Beleg(e) auf Konto … umkontieren**.

> Anders als bei **Kontierung ändern** entsteht hier kein Änderungsbeleg. Betrag, Datum, Text und Gegenkonto bleiben, die Bestände beider Konten ändern sich. Belege in abgeschlossenen Perioden lassen sich nicht markieren.

## Trefferqualität der Vorschläge

**Trefferqualität** zeigt, wie gut die Kontierungsvorschläge des Bankimports treffen. Für jede Quelle eines Vorschlags (z. B. „Hallenrechnung im Verwendungszweck“, „Regel: SumUp-Auszahlung“, „Historie über den Namen“) siehst du, wie oft er unverändert gebucht und wie oft er geändert wurde.

- **Geändert** heißt: anderes Gegenkonto oder andere Hallenrechnung. Geänderte Beträge, etwa die SumUp-Gebühr oder eine Aufteilung, zählen nicht.
- **Von / Bis** wählt den Zeitraum nach Buchungsdatum. Darunter steht, wie viele Umsätze ohne Vorschlag gebucht wurden.
- Ein Klick auf eine Quelle zeigt die einzelnen Buchungen mit Vorschlag und tatsächlich gebuchten Konten; **Zurück** führt zur Übersicht.
- **Auffällig ab Änderungen (%)** und **bei mindestens Vorschlägen** legen fest, wann eine Quelle als „wird oft geändert“ gilt (mit Recht zum Buchen änderbar, **Speichern**). Solche Vorschläge tragen im Bankimport den Hinweis „wird oft geändert (… % von …)“ – hier lohnt sich ein genauer Blick oder eine bessere Regel.

## Automatik: sichere Zahlungseingänge

Zahlungseingänge, die eindeutig zu einer offenen Hallenrechnung gehören, kann das Portal selbst buchen. Das geschieht nach festen Regeln, ohne KI, beim Einlesen eines Kontoauszugs und jeden Morgen nach dem Bankabruf.

**Sicher** ist ein Zahlungseingang nur, wenn der offene Betrag genau bezahlt wird und eines davon zutrifft:

- Die Rechnungsnummer steht im Verwendungszweck.
- Die IBAN gehört einem bekannten Zahler, und nur eine seiner offenen Rechnungen hat diesen Betrag.
- Die IBAN gehört einem bekannten Zahler, und er bezahlt genau alles, was bei ihm offen ist.

Alles andere bleibt im Bankimport stehen und wartet auf dich: Teil- und Überzahlungen, Umsätze, bei denen nur der Betrag passt, mehrere mögliche Rechnungen, Vorschläge aus früheren Buchungen, SumUp und Lastschriften. Unter dem Umsatz steht **Bitte prüfen** mit dem Grund.

Klicke auf **Automatik**. Unter **Automatisch buchen** wählst du:

| Auswahl | Was passiert |
| --- | --- |
| **Aus** | Nichts wird automatisch gebucht oder festgehalten. |
| **Probelauf** (Vorgabe) | Nichts wird automatisch gebucht. Die Liste zeigt, was das Portal gebucht hätte, und ob du es inzwischen genauso gebucht hast. |
| **An** | Sichere Treffer werden sofort gebucht, die Rechnung gilt als bezahlt, und das Rechnungs-PDF hängt als Beleg an der Buchung. |

Darunter steht die **Kontrollliste**. Mit **Geprüft** hakst du einen Eintrag ab, mit **Alle … als geprüft abhaken** die ganze Liste. Solange etwas offen ist, erinnert dich der Arbeitsvorrat daran. Ein Eintrag **nicht gebucht** nennt den Grund, z. B. eine abgeschlossene Periode.

> **Falsch gebucht?** Storniere die Buchung wie gewohnt. Das Portal bucht diesen Umsatz danach nicht noch einmal automatisch. Automatische Buchungen erkennst du am Erfasser **Automatik**.

> Die Automatik beginnt erst, wenn das Konto seiner IBAN zugeordnet ist. Das geschieht bei der ersten Buchung aus dem Bankimport.

## Automatik: neue Belege zu gebuchten Zahlungen

Kommt eine Rechnung erst an, wenn die Zahlung schon gebucht ist, sucht das Portal stündlich die passende Buchung ohne Beleg. Öffne **Automatik** und wähle oben **Belege**.

- **Sicher** ist ein Treffer nur, wenn der Betrag genau gleich ist, die Zahlung zeitlich passt und der Buchungstext den Absender nennt.
- Passt nur der Betrag, steht der Beleg als Vorschlag mit **bitte bestätigen** in der Liste – auch wenn die Automatik eingeschaltet ist.
- Gebucht wird dabei nichts, der Beleg wird nur an die Buchung gehängt.

| Automatisch zuordnen | Was passiert |
| --- | --- |
| **Aus** | Neue Belege werden nicht verglichen. |
| **Probelauf** (Vorgabe) | Nichts wird von selbst zugeordnet. Mit **Zuordnen** übernimmst du einen Treffer mit einem Klick. |
| **An** | Sichere Treffer werden sofort zugeordnet und stehen zum Nachsehen in der Liste. |

**Passt nicht** nimmt einen Vorschlag aus der Liste; das Portal schlägt diesen Beleg dann nicht mehr vor. Der Beleg selbst bleibt offen – du ordnest ihn wie gewohnt an der richtigen Buchung zu. Mit **Geprüfte einblenden** siehst du abgelehnte Vorschläge als „abgelehnt – passt nicht“ und holst sie mit **Zurücknehmen** zurück. Gehört eine Buchung schon zu einer Rechnung (z. B. eine online bezahlte Hallenrechnung), schlägt das Portal dafür nur den Beleg genau dieser Rechnung vor.

> **Falsch zugeordnet?** Löse den Beleg an der Buchung (Recht *Belegverknüpfung lösen*). Das Portal ordnet ihn danach nicht noch einmal automatisch zu.

## Perioden abschließen

Nach der Kassenprüfung oder zum Monatsende schließt du vergangene Monate ab, damit sich darin nichts mehr ändert.

![FI-Perioden: abgeschlossene Monate mit Datum und Benutzer, je Monat „Ab hier öffnen“](bilder/fi-perioden.png)

1. Klicke auf **Perioden** (bei schmalem Fenster im Menü **…** rechts neben den Knöpfen). Mit den Pfeilen wechselst du das **Geschäftsjahr**.
2. Je Monat siehst du die Zahl der Buchungen und ob er offen oder abgeschlossen ist.
3. Klicke beim gewünschten Monat auf **Bis hier abschließen**. Abgeschlossen wird immer lückenlos bis einschließlich dieses Monats; der laufende Monat bleibt offen.
4. Musst du doch noch etwas korrigieren, klicke **Ab hier öffnen** und gib einen Grund an. Damit sind dieser und alle späteren Monate wieder offen.

In abgeschlossenen Monaten sind keine Buchungen, Stornos und Änderungen mehr möglich. Belege, Notizen, Rechnungs- und Projektzuordnungen kannst du weiter pflegen. Über der Tabelle steht dann „Perioden bis MM/JJJJ sind abgeschlossen“. Siehe auch [Abschluss und Kassenprüfung](kapitel:tco-abschluss-kassenpruefung).

## Änderungshistorie

**Änderungshistorie** zeigt die Änderungsbelege der Buchung, deren Belegdialog oder Storno gerade geöffnet ist: wer wann einen Beleg zugeordnet oder entfernt, storniert oder eine Periode geöffnet hat.

![Änderungshistorie der FI-Belege: je Tag und Benutzer jede geänderte Angabe mit altem und neuem Wert](bilder/fi-aenderungshistorie.png)

## Funktionen im Einzelnen

Die Schritte stehen ausführlich in den Abschnitten oben. Hier je Funktion, **wer** sie darf und **was danach** passiert. Maßgeblich sind die Rechte der App *FI-Belege* unter **Administration → Rollen**; einzelne Funktionen (Bankimport, manuelle Buchung) lassen sich zusätzlich unter **Administration → Funktionen** abschalten. Eine Buchung, die jemand anders gerade bearbeitet, ist für dich gesperrt.

![Auswahl des Geldkontos über dem Buchungszeitraum: Bank-, Kassen- und Kreditkonten oben, darunter die übrigen Konten (Beträge verfremdet)](bilder/fi-geldkonto.png)

### Buchungen anzeigen, T-Konten, Teilzahlungen
- **So geht es:** Zeitraum, Konto, **Go**; **Liste**/**T-Konten**; **T-Konten der Buchung**; Teilzahlungen in der Spalte **Rechnung** (Klick auf die Rechnungsnummer).
- **Wer darf:** alle mit *FI-Belege anzeigen, Notizen erfassen* (Kassenwart, Kassenprüfer, Vorstand).
- **Danach:** nur Anzeige.

### Notiz schreiben / löschen
- **So geht es:** Notizsymbol → Text → sichern; **Löschen** bei eigener Notiz.
- **Wer darf:** wie Anzeigen; löschen nur die eigenen.
- **Danach:** Die Notiz steht an der Buchung mit Name und Zeitpunkt, auch in abgeschlossenen Perioden.

### Kontoauszug importieren
- **So geht es:** **Importieren** → Konto → Datei (CSV, camt oder MT940) → Vorschläge prüfen → **Ausgewählte Umsätze buchen**.
- **Wer darf:** Kassenwart mit *Bankimport und manuelle Buchungen …*.
- **Danach:** Je Umsatz entsteht eine Buchung. Zugeordnete Hallenrechnungen gelten als (teil)bezahlt, Lastschriften als eingezogen; Rücklastschriften öffnen die Rechnung wieder. Belege hängen an den Buchungen.

### Nur sichere Treffer buchen
- **So geht es:** **Importieren** → Konto → Datei oder **Abgerufene laden** → **Nur sichere Treffer buchen**.
- **Wer darf:** wie Importieren.
- **Danach:** Die eindeutigen Zahlungseingänge sind gebucht, die übrigen Umsätze bleiben im Dialog stehen.

### Automatik einstellen und Einträge abhaken
- **So geht es:** **Automatik** → **Zahlungseingänge** → **Automatisch buchen** wählen; **Geprüft** bzw. **Alle … als geprüft abhaken**.
- **Wer darf:** wie Importieren; umschalten nur in einer Anmeldung mit Kennwort (nicht mit API-Schlüssel). Ansehen: wie Anzeigen.
- **Danach:** Die Einstellung gilt ab dem nächsten Einlesen bzw. Bankabruf. Abgehakte Einträge verschwinden aus Liste und Arbeitsvorrat, **Geprüfte einblenden** zeigt sie wieder.

### Neue Belege zuordnen lassen
- **So geht es:** **Automatik** → **Belege** → **Automatisch zuordnen** wählen; je Eintrag **Zuordnen**, **Passt nicht** bzw. **Geprüft**.
- **Wer darf:** wie Importieren; umschalten nur in einer Anmeldung mit Kennwort. Ansehen: wie Anzeigen.
- **Danach:** Der Beleg hängt an der Buchung und gilt in Paperless als verbucht. Der Betrag muss dafür in Paperless eingetragen sein.

### Von der Bank abrufen
- **So geht es:** **Importieren** → Konto → **Umsätze ab** prüfen → **Von der Bank abrufen** → ggf. PIN eingeben und in der App freigeben.
- **Wer darf:** Kassenwart mit *Bankimport und manuelle Buchungen …*; nur in einer Anmeldung mit Kennwort (nicht mit API-Schlüssel).
- **Danach:** Die neuen Umsätze sind im Portal gespeichert und stehen im Dialog zum Buchen bereit; neue PDF-Kontoauszüge liegen in Paperless (Dokumenttyp **Kontoauszug**).

### Abgerufene laden
- **So geht es:** **Importieren** → Konto → **Abgerufene laden**.
- **Wer darf:** wie Importieren.
- **Danach:** Die gespeicherten Umsätze ab dem gewählten Tag stehen im Dialog; die Bank wird nicht gefragt.

### Bankzugang einrichten
- **So geht es:** **Importieren** → **Bankzugang** → **Einrichten** bzw. **Neu einrichten** → PIN, TAN-Gerät und Freigabe wie gefragt.
- **Wer darf:** wie Importieren. Die Zugangsdaten selbst pflegt ein Administrator unter **Schnittstellen**.
- **Danach:** Bank, TAN-Verfahren und Konten sind bekannt; Abruf und nächtlicher Job können laufen.

### TAN-Verfahren und -Gerät speichern
- **So geht es:** **Importieren** → **Bankzugang** → **TAN-Verfahren** wählen, **TAN-Medium (Gerät)** eintragen → **Speichern**.
- **Wer darf:** wie Importieren.
- **Danach:** Die nächste Anmeldung nutzt Verfahren und Gerät.

### Jetzt abrufen (im Bankzugang)
- **So geht es:** **Importieren** → **Bankzugang** → **Jetzt abrufen**.
- **Wer darf:** wie Importieren.
- **Danach:** wie **Von der Bank abrufen**, aber ohne die Umsätze gleich anzuzeigen – das macht danach **Abgerufene laden**.

### Zuordnung aufheben (im Bankimport)
- **So geht es:** auf der Karte **Zuordnung aufheben**.
- **Wer darf:** wie Importieren.
- **Danach:** Der Umsatz wird ohne Rechnungs- bzw. Laufbezug von Hand kontiert.

### Manuelle Buchung
- **So geht es:** **Manuelle Buchung** → Konto → Karten erfassen (**Weitere Buchung**, **Kopieren**, **Entfernen**, **Aufteilen**) → **Erfasste Buchungen buchen**.
- **Wer darf:** wie Importieren; nur Konten, die in den Einstellungen dafür freigegeben sind.
- **Danach:** Falsche Gegenkonten korrigierst du mit **Kontierung ändern**, falsches Datum oder falschen Betrag per Storno.

### Aus Zetteln übernehmen
- **So geht es:** **Manuelle Buchung** → Kasse → **Aus Zetteln übernehmen** → Belege ablegen, **Scannen**, **Aus Paperless wählen** oder **Text einfügen** → gelbe Stellen klären → **Geld und Kasse** ausfüllen → bestätigen → **Abrechnung buchen**.
- **Wer darf:** wie Manuelle Buchung.
- **Danach:** Clubhauseinnahme und Ausgaben sind gebucht, die Kurzfassung steht als Notiz an der Buchung, das PDF mit allen Belegen liegt in Paperless. Falsch gebucht? Per Storno zurücknehmen.

### Kassensturz
- **So geht es:** **Kassensturz** im Kopf oder **Zählen** in der Tageszeile von Konto 1000 → Stichtag prüfen → Anzahl je Schein und Münze eintragen, mit −/+ zählen bzw. den Vorschlag der letzten Zählung ändern (oder **Nur Summe eingeben**, **Liste leeren**) → bei Differenz **Grund / Bemerkung** → **Gezählt von**, **Zeuge** → **Kassensturz speichern**; bei Differenz danach **Differenz buchen**.
- **Wer darf:** Kassenwart mit *Bankimport und manuelle Buchungen …*; **Differenz buchen** nur, wenn die manuelle Buchung eingeschaltet ist.
- **Danach:** Ein Protokoll ist gespeichert, als PDF in Paperless abgelegt (sonst **In Paperless ablegen**) und erscheint unter **Frühere Kassenstürze** und in der Kassenprüfung; gebucht wird erst mit **Differenz buchen** (PDF als Beleg angehängt) und dem Buchen in der manuellen Buchung.

### Kontoblätter als PDF
- **So geht es:** **Kontoblätter** im Kopf (neue Ansicht: **Mehr**, **Kontoblätter als PDF**) → Geschäftsjahr, Zeitraum, Konten und Fassung wählen → **PDF anzeigen**.
- **Wer darf:** alle, die die FI-Belege ansehen dürfen.
- **Danach:** Das PDF öffnet sich zum Drucken oder Herunterladen. Gebucht oder abgelegt wird nichts.

### Kassensturz korrigieren
- **So geht es:** nach dem Speichern **Korrigieren** oder unter **Frühere Kassenstürze** Eintrag aufklappen → **Korrigieren** → **Begründung** eintragen → **Korrigieren** → Anzahlen, Grund, gezählt von, Zeuge ändern → **Korrektur speichern**.
- **Wer darf:** wie Kassensturz (Kassenwart mit *Bankimport und manuelle Buchungen …*); nicht, wenn der Stichtag in einer abgeschlossenen Periode liegt.
- **Danach:** Neue Fassung mit Begründung, wer und wann; die alte Fassung bleibt erhalten. Das PDF wird als neue Version desselben Paperless-Dokuments abgelegt; ist die Differenz schon gebucht, zeigt die neue Fassung nur noch den Rest.

### Rechnung nachträglich zuordnen
- **So geht es:** Spalte **Rechnung** → **Rechnung zuordnen …** → Rechnung wählen.
- **Wer darf:** wie Importieren.
- **Danach:** Die Hallenrechnung gilt als bezahlt bzw. teilbezahlt und verschwindet ggf. aus dem Mahnwesen.

### Beleg zuordnen / Datei ablegen
- **So geht es:** Symbol **Beleg zuordnen** → Dokumente anhaken (**Per ID hinzufügen** für schon vergebene) → **Zuordnen**; oder Datei auf die Spalte ziehen bzw. Strg+V im Belegdialog; am Handy im Belegdialog **Scannen**.
- **Wer darf:** wie Importieren.
- **Danach:** Der Beleg hängt an der Buchung (bei Sammelbeleg an allen Buchungen mit gleicher externer Nummer); neue Dateien werden vorher in Paperless abgelegt.

### Kein Beleg nötig setzen / aufheben
- **So geht es:** neue Ansicht → Buchung wählen oder **Fehlende Belege** → **Kein Beleg nötig** → **Grund** → **Übernehmen**; mehrere auf einmal unter **Fehlende Belege** links anhaken; zurück mit **Markierung aufheben** (je Buchung).
- **Wer darf:** wie Importieren.
- **Danach:** Die Buchung zählt nicht mehr als Buchung ohne Beleg. Der Vorgang steht in der Änderungshistorie.

### Rechnung der Buchung als Beleg zuordnen
- **So geht es:** neue Ansicht → **Fehlende Belege** (oder Buchung wählen) → **Rechnung zur Buchung** ist ausgewählt → **Zuordnen und weiter** bzw. **Zuordnen**.
- **Wer darf:** wie Importieren.
- **Danach:** Die Rechnung liegt in Paperless und hängt an der Buchung. Bei neuen Online-Zahlungen geschieht das von selbst.

### Alte Einzüge belegen
- **So geht es:** **Fehlende Belege** → **Alte Einzüge belegen** → **Jahr** → Einzüge prüfen → **Protokolle erzeugen und zuordnen**.
- **Wer darf:** wie Importieren.
- **Danach:** Je Einzug liegt ein Protokoll in Paperless und hängt an allen Buchungen des Einzugs; sie zählen nicht mehr als Buchungen ohne Beleg.

### Beleg einer früheren Zahlung übernehmen
- **So geht es:** Symbol oder Gegenkonto-Name → frühere Buchung wählen → **Beleg verknüpfen**.
- **Wer darf:** wie Importieren.
- **Danach:** Derselbe Beleg hängt an beiden Buchungen.

### Beleg von der Buchung entfernen
- **So geht es:** Büroklammer → Dokument → **Beleg … von der Buchung entfernen** → Begründung → **Entfernen**.
- **Wer darf:** Kassenwart mit *Belegverknüpfung lösen*; ohne dieses Recht nur die eigene Zuordnung in den ersten 15 Minuten.
- **Danach:** Die Verknüpfung ist weg, das Dokument bleibt in Paperless. Der Vorgang steht in der Änderungshistorie.

### Mit Projekt verknüpfen / Verknüpfung lösen
- **So geht es:** **Mit Projekt verknüpfen** bzw. **Projekt: …** → Projekt → **Verknüpfen**; **Verknüpfung lösen**.
- **Wer darf:** wie Importieren.
- **Danach:** Die Zahlung zählt im Projekt unter „Zahlungen und Rechnungen“ und im Projektbericht.

### Kontierung ändern
- **So geht es:** Buchung öffnen → **Kontierung ändern** bzw. **Kontierung ergänzen** → Positionen anpassen, bis **Soll = Haben** erscheint → **Grund** → **Speichern**.
- **Wer darf:** nur mit dem Recht *Kontierung gebuchter FI-Belege ändern*; nicht in abgeschlossenen Perioden.
- **Danach:** Auswertungen, Haushaltsplan und Jahresabschluss rechnen mit den neuen Gegenkonten. Der Grund steht als Notiz an der Buchung, alte und neue Werte in der Änderungshistorie.

### Stornieren
- **So geht es:** **Stornieren** → **Stornogrund** → **Stornieren**.
- **Wer darf:** Kassenwart mit *FI-Belege stornieren*; nicht in abgeschlossenen Perioden.
- **Danach:** Gegenbuchung mit getauschtem Soll und Haben; der Grund steht an beiden Buchungen. Eine zugeordnete Hallenrechnung ist danach wieder offen.

### Überweisung an Einreicher
- **So geht es:** **Überweisung an Einreicher** → **Vorschau und QR-Code** → prüfen, ggf. **QR-Code neu erzeugen** → in der Banking-App überweisen → **Überweisung bestätigen**.
- **Wer darf:** wie Anzeigen; nur mit eingerichtetem Paperless.
- **Danach:** Der Beleg bekommt in Paperless den Status „gezahlt“. Die Buchung entsteht mit dem nächsten Kontoauszug.

### Geldkonto tauschen
- **So geht es:** **Geldkonto tauschen** → **Belege suchen** → markieren → neues Konto → umkontieren.
- **Wer darf:** nur mit dem Recht *Geldkonto bereits gebuchter FI-Belege austauschen*.
- **Danach:** Die Bestände beider Konten ändern sich; ohne Storno und ohne Änderungsbeleg, nicht in abgeschlossenen Perioden.

### Perioden abschließen / öffnen
- **So geht es:** **Perioden** → **Bis hier abschließen** bzw. **Ab hier öffnen** (mit Grund).
- **Wer darf:** Kassenwart mit *FI-Perioden … abschließen und wieder öffnen*.
- **Danach:** In abgeschlossenen Monaten sind keine Buchungen, Stornos oder Geldkontotausche mehr möglich; Belege, Notizen und Zuordnungen schon.

### Änderungshistorie
- **So geht es:** **Änderungshistorie** bei geöffnetem Beleg- oder Stornodialog.
- **Wer darf:** wie Anzeigen.
- **Danach:** nur Anzeige.

## Gut zu wissen

- Die Buchhaltung ist eine Einnahmen-Ausgaben-Rechnung. Gebucht wird, wenn das Geld fließt.
- Falsches Gegenkonto oder fehlende Aufteilung: **Kontierung ändern**. Falsches Datum oder falscher Gesamtbetrag: stornieren und neu buchen.
- Soll und Haben müssen immer gleich hoch sein. Bankimport, manuelle Buchung und **Kontierung ändern** speichern sonst nicht. Nur aus SAP übernommene Buchungen werden nicht geprüft; Abweichungen zeigt der Filter **Kontierung unvollständig**.
- Welche Konten der Bankimport vorschlägt, regelt die Kontenfindung in den Einstellungen; die Konten selbst pflegst du in [Konten und Produkte](kapitel:tco-konten-produkte).
- Belege, die keiner Buchung zugeordnet sind, findest du auch im Arbeitsvorrat.
- Der nächtliche Abruf ist der Job **Kontoumsätze abrufen (FinTS)** (täglich 6:30 Uhr, unter Administration → System → Jobs). Er läuft nur, wenn die PIN gespeichert ist. Verlangt die Bank eine Freigabe, scheitert er mit Hinweis – dann einmal **Von der Bank abrufen** und freigeben.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Eine Zahlung wird keiner Rechnung zugeordnet. | Der Verwendungszweck enthält keine Rechnungsnummer und der Betrag passt nicht. Wähle im Bankimport **Hallenrechnung wählen …** oder nachträglich in der Spalte **Rechnung** **Rechnung zuordnen …**. |
| Der Saldo stimmt nicht mit der Bank überein. | Im Bankimport auf **Differenz zur Bank** achten und **Bereits gebuchte Umsätze einblenden**. Prüfe sonst den Jahresanfangsbestand im Kontenstamm. |
| **Kontierung ändern** fehlt. | Dir fehlt das Recht, die Funktion ist abgeschaltet, die Buchung ist storniert oder ihre Periode ist abgeschlossen. |
| **Speichern** bei **Kontierung ändern** ist grau. | Der Betrag ist noch nicht ganz verteilt, ein Gegenkonto oder Betrag ist leer, oder der Grund fehlt. |
| **Stornieren** ist grau. | Die Buchung ist schon storniert, selbst ein Storno oder ihre Periode ist abgeschlossen. |
| Knöpfe wie **Importieren** oder **Manuelle Buchung** fehlen. | Dir fehlt das Recht zum Buchen, oder die Funktion ist in den Einstellungen abgeschaltet. |
| Der Knopf **Kassensturz** fehlt. | Dir fehlt das Recht zum Buchen, oder unter **Kasse und Konten ohne Bankdatei** ist kein Kassenkonto (Geldkonto) freigegeben. |
| **Korrigieren** meldet „abgeschlossene Periode“. | Der Monat des Stichtags ist abgeschlossen. Mach einen neuen Kassensturz zu einem aktuellen Stichtag; die alte Fassung bleibt als Nachweis. |
| Der Kassensturz zeigt eine Differenz, obwohl richtig gezählt wurde. | Prüfe den **Stichtag** und ob alle Kassenbelege bis dahin gebucht sind. Fehlende Buchungen erst nachholen, dann neu zählen. |
| Hinweis „Paperless ist nicht eingerichtet“. | Ohne Paperless lassen sich keine Belege anzeigen oder zuordnen. Ein Administrator richtet es in den Einstellungen ein. |
| **Von der Bank abrufen** meldet „Die Bank verlangt eine Freigabe“ beim nächtlichen Abruf. | Einmal im Bankimport **Von der Bank abrufen** wählen und in der App freigeben. |
| „Die Produkt-ID wird nicht anerkannt“. | Die FinTS-Produkt-ID ist falsch oder noch nicht freigeschaltet (die Registrierung dauert 10 bis 15 Werktage). |
| „PIN oder Anmeldename falsch, oder Zugang gesperrt“. | PIN und Anmeldenamen unter Schnittstellen prüfen; nach mehreren Fehlversuchen sperrt die Bank den Zugang – dann bei der Bank entsperren lassen. |
| Die Knöpfe **Von der Bank abrufen** fehlen. | Für das Konto ist noch kein Bankzugang eingerichtet (**Bankzugang** → **Einrichten**), oder die Funktion „Bankabruf per FinTS“ ist abgeschaltet. |
| Ein Dokument fehlt in der Belegauswahl. | Es ist schon einer anderen Buchung zugeordnet. Hole es mit **Per ID hinzufügen** dazu. |
