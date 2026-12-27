---
titel: Einstellungen, Funktionen und Hilfe pflegen
teil: 7
reihenfolge: 20
apps: /admin/einstellungen, /admin/funktionen, /admin/hilfe
fuer: Administratoren, Vorstand
stand: 2026-12-27
---
In den Einstellungen steht alles, was der Verein selbst festlegt: Vereinsdaten, Bank, Preise der Abrechnung, Texte der E-Mails und vieles mehr. Unter **Funktionen** schaltest du ganze Apps ein oder aus. Unter **Hilfe und Neuigkeiten** pflegst du Erklärvideos und Meldungen.

Du findest die Apps im Menü unter **Administration**.

![Einstellungen: Bereiche links, Allgemein rechts](bilder/einstellungen.png)

## Einstellungen

Links stehen die Kapitel, gegliedert nach Fachbereich. Du siehst nur Kapitel, für die du das Recht hast.

![Einstellungen → E-Mail-Texte: je Anlass der Standardtext oder der Text des Vereins](bilder/einstellungen-mailtexte.png)

| Kapitel | Was dort steht |
| --- | --- |
| Portal | Name, Logo, Akzentfarbe, Anschrift, Adresse des Portals für Links in E-Mails, saisonale Gestaltung. |
| Verein und Bank | Vereinsdaten, Bankverbindung, Kopfband-Logo (weiß auf Orange, PNG oder JPEG; ein anderes Format, etwa ein BMP aus SAP, ersetzen die Ausdrucke durch das weiße TCO-Logo, mit Hinweis an dieser Stelle). |
| Vereinsunterlagen | Register der wichtigen Dokumente: Freistellungsbescheid, Satzung, Vereinsregisterauszug, Vorstandsliste, Versicherungsnachweis, Bankbestätigung. Mit **Unterlage** legst du einen Eintrag an (Art, Bezeichnung, Datum, gültig bis, Notiz, aktiv) und ziehst die Datei in den Dialog; sie geht nach Paperless, das Portal merkt sich die Verknüpfung. Ein Dokument, das schon in Paperless liegt, verknüpfst du mit **Paperless-Dokument verknüpfen**. Gültige Unterlagen kannst du im Förderschreiben als Anlage ankreuzen; 90 Tage vor dem Ablauf steht die Unterlage im Arbeitsvorrat des Vorstands. Entfernen löst nur den Eintrag, das Dokument bleibt in Paperless. |
| Tennishalle | Abrechnung, Rechnungsversand, Benachrichtigungen der Platzbuchung, Hallenschlüssel. |
| Finanzen | Konten und Bank, Beitragseinzug mit Gläubiger-ID, Mahnwesen, Online-Zahlung, Zuwendungsbestätigungen, Haushaltsplan, Zahlungslauf (Vier-Augen-Prinzip, Betragsgrenzen, Pauschalen). |
| Clubhaus und Verzehr | Zuordnungen der Getränkebelege, Verzehr. |
| Mitglieder | Geburtstage und Jubiläen, LSVS-Bestandsmeldung, Datenauskunft. |
| Weitere | Vorstandssitzungen, Instandhaltung, Förderung (Förderstellen, **Texte der Schreiben** für Antrag und Verwendungsnachweis mit dem Editor der Protokolle und Platzhaltern, eigene Word-Vorlagen). |
| Kontenfindung | Welcher Vorgang welches Konto bebucht; die Konten pflegst du hier. |
| E-Mail-Texte | Alle Texte der E-Mails des Portals an einer Stelle. |
| Claude-Verbrauch | Was die KI kostet: Claude (Spielberichte lesen) und OpenAI (Belege in Paperless auslesen). |

Was die wichtigsten Einstellungen technisch bewirken, steht im Anhang unter [Technik: Einstellungen und Schnittstellen](kapitel:tco-anhang-technik).

## Funktionen

![Funktionen: Schalter je Anwendung, Bereich und App](bilder/funktionen.png)

Die Seite zeigt Anwendungen, Bereiche, Apps und einzelne Funktionen als Baum mit Schaltern. Oben: Suche (App, Funktion), **Alle aufklappen** und **Zuklappen**.

- Aus heißt: für alle unsichtbar, auch für Administratoren. Daten und Rollen bleiben erhalten. Beim Abschalten fragt das Portal nach (**Funktion abschalten**).
- Mit dem Kalendersymbol (**Zeitraum im Jahr festlegen**) beschränkst du eine App auf **Nur in einem Zeitraum des Jahres** mit **Von (jedes Jahr)** und **Bis (einschließlich)**, etwa die Mannschaftsmeldung vom 1.11. bis 12.12. Ein Zeitraum darf über den Jahreswechsel reichen.
- Ein Schalter wirkt sofort, ohne eigenes Sichern. Im Zeitraum-Dialog speichert **Sichern** den Zeitraum, **Auf Standard zurücksetzen** stellt den ausgelieferten wieder her.

## Hilfe und Neuigkeiten

![Hilfe und Neuigkeiten: Erklärvideos und Anleitungen je App](bilder/hilfe-pflegen.png)

- **Erklärvideos** und Anleitungen je App hochladen. Der Knopf „Hilfe“ in der App zeigt sie an.
- **Neuigkeiten** („Was ist neu“) erscheinen nach der Anmeldung einmal für alle, die die betroffene App sehen.
- Das Anwenderhandbuch selbst wird mit dem Portal ausgeliefert und mit jeder neuen Version aktualisiert.

## Funktionen im Einzelnen

Jede Funktion mit Weg, Berechtigung und Folge. **Wer darf** nennt die übliche Rolle; maßgeblich sind die Rechte, die unter **Administration → Rollen** vergeben werden. Ein Kapitel der Einstellungen kann immer nur eine Person gleichzeitig bearbeiten.

![Ein E-Mail-Text aufgeklappt: Betreff und Text mit Platzhaltern wie {Vorname} (Links gekürzt)](bilder/einstellungen-mailtext-anpassen.png)

### Einstellung ändern
- **So geht es:** **Einstellungen** → Kapitel links → Werte ändern → **Sichern** im Kapitel.
- **Wer darf:** Kapitel „Portal“ mit *Systemeinstellungen ändern*; die Fachkapitel mit dem Pflegerecht der jeweiligen App (z. B. Rechnungen verwalten, Mahnwesen).
- **Danach:** Die Einstellung gilt sofort für alle; was sie bewirkt, steht im Kapitel selbst und im [Anhang Technik](kapitel:tco-anhang-technik). Die Änderung steht in den Änderungsbelegen.

### Vorkasse für Hallenbuchungen einstellen
- **So geht es:** **Einstellungen → Finanzen → Online-Zahlung**, Abschnitt **3. Hallenbuchungen: gleich online bezahlen (Vorkasse)**. Dort stehen drei Regeln nebeneinander:
  - **Pflicht nach Personengruppe**: *aus*, *nur Erstkunden (bis zur ersten bezahlten Hallenrechnung)* oder *alle Hallennutzer ohne Mitgliedschaft*.
  - **Pflicht für alle Buchenden – von / bis**: Wer in diesem Zeitraum bucht, bezahlt gleich online – auch Mitglieder. Maßgeblich ist der Tag, an dem gebucht wird, nicht der Spieltermin. Beide Felder leer = aus, nur **von** = ohne Ende.
  - **Freiwillig**: Mit dem Haken *„Gleich online bezahlen“ … als Option neben der Rechnung anbieten* wählt jeder, der nicht muss, im Buchungsdialog zwischen Rechnung und sofortiger Zahlung.

  Dazu die **Zahlungsfrist (Minuten)** (10 bis 1440, Vorgabe 30; bei kurzfristigen Buchungen endet die Frist spätestens mit Spielbeginn) → **Sichern** in der Leiste am unteren Rand. Welche E-Mails die Buchenden dazu bekommen (reserviert, bezahlt mit Rechnung, verfallen, Zahlung zu spät), stellst du unter **Tennishalle → Platzbuchung: Benachrichtigungen → Vorkasse** ein (Vorgabe E-Mail).
- **Wer darf:** wer *Online-Zahlung einrichten* darf (üblich: Kassenwart, Vorstand).
- **Danach:** Betroffene reservieren eine Hallenstunde nur vorläufig und bezahlen sie sofort per SumUp bzw. PayPal; erst dann gilt die Buchung. Das Portal legt dabei die Rechnung an und bucht die Zahlung in FI wie „Jetzt bezahlen“. Nicht bezahlte Stunden gibt der Job **Online-Zahlungen prüfen** nach der Frist wieder frei – auch bei der freiwilligen Zahlung. Von der Pflicht ausgenommen sind Personen mit dem Kennzeichen *nie Vorkasse*, Abos sowie Buchungen durch Hallenwart oder Platzverwaltung. Die Übersicht **Vorkasse Hallenbuchungen** kennzeichnet freiwillige Zahlungen mit „freiwillig online“. Ohne eingerichteten Anbieter gilt keine Vorkasse; das Kapitel warnt dann.

### Warteliste der Platzbuchung einstellen
- **So geht es:** **Einstellungen → Tennishalle → Platzbuchung: Benachrichtigungen**, Abschnitt **Warteliste: Zeit ist frei geworden**: Weg der Nachricht wählen (*aus* = keine Warteliste). Mit dem Haken **der Reihe nach anbieten und so lange reservieren** legst du fest, wie viele Minuten jeder Zeit zum Buchen hat, wie viele es in den letzten 24 Stunden sind und ab wann alle gleichzeitig Bescheid bekommen. Dann **Sichern**.
- **Wer darf:** wer die *Platzverwaltung* pflegt.
- **Danach:** Gilt sofort für Halle und Freiplätze, laufende Angebote behalten ihre Frist. Ohne den Haken bekommen immer alle Wartenden gleichzeitig eine Nachricht, und wer zuerst bucht, bekommt den Platz.

### Zahlungseingang einer Vorkasse bestätigen
- **So geht es:** **Einstellungen → Finanzen → Online-Zahlung**, Liste **Vorkasse Hallenbuchungen**: bei einer Buchung mit **Zahlung offen bis …** **Zahlungseingang bestätigen**, im Dialog eine Begründung eintragen (z. B. „bar beim Hallenwart“) → **Bestätigen**.
- **Wer darf:** wer *Online-Zahlung einrichten* darf. Die Liste sehen alle mit *Online-Zahlungen ansehen*.
- **Danach:** Die Buchung gilt und wird nicht mehr freigegeben; abgerechnet wird sie wie jede andere über die App „Rechnungen verwalten“, eine Online-Zahlung ist nicht mehr möglich. Eine bezahlte und danach stornierte Buchung oder eine Zahlung nach Fristende erscheint als **Online-Zahlung klären** im Arbeitsvorrat: beim Anbieter erstatten oder als Guthaben verrechnen, dann **Geklärt**. Steht bei einer bezahlten Zahlung der Hinweis, dass nur die Buchung fehlt (z. B. „Gegenkonto = Buchungskonto“ oder kein Verrechnungskonto), bleibt die Stunde reserviert und der Kunde bekommt keine Absage: Berichtige die Einstellung und **Sichern** – das Portal bucht sofort nach (sonst alle 10 Minuten) und schickt „Zahlung erhalten“. **Erneut verbuchen** stößt das von Hand an. Das Erlöskonto Hallenmiete (8003) kann kein Verrechnungskonto sein.

### Konten in der Kontenfindung pflegen
- **So geht es:** **Einstellungen → Kontenfindung**: in der Zeile des Vorgangs ein Konto aus dem Kontenstamm wählen. Gespeichert wird sofort, die Meldung oben bestätigt es. Die Zeilen sind gruppiert (Finanzen, Online-Zahlung und SumUp, Halle und Platz, Clubhaus und Theke, Gutscheine und Veranstaltungen). Neu hier und nur hier gepflegt: **SumUp-Auszahlung: Kartenzahlungen der Theke** (Vorgabe 8005), **SumUp-Auszahlung: Gebühren** (Vorgabe 4970) und **Teilnahmegebühren: Standardkonto** (gilt, wenn eine Veranstaltung kein eigenes Erlöskonto hat).
- **Wer darf:** je Zeile, wer sie im Fachkapitel ändern dürfte (z. B. Verzehr: *Verzehr verwalten*, Online-Zahlung: *Online-Zahlung einrichten*). Die neuen Zeilen: *Stammdaten pflegen* oder *Online-Zahlung einrichten*. Zeilen ohne Recht siehst du nur oder gar nicht.
- **Danach:** Das Konto steht in der Einstellung des Fachkapitels (keine Kopie), dort siehst du denselben Wert. Listen (Konten mit Bankdatei) und Konten am Produkt (Hallenprodukte, Zehnerkarte, Pfand) pflegst du weiter an ihrer Stelle; die Spalte **Pflege** führt dorthin. Hallenrechnungen buchen fest auf 8003, ein abweichendes Konto steht am Hallenprodukt.

### E-Mails zum Gutschein-Kauf einschalten
- **So geht es:** **Einstellungen → Finanzen → Online-Zahlung**, Abschnitt **4. Gutscheine**: **Zahlungsdaten nach der Bestellung, Gutschein mit Code nach dem Zahlungseingang** ankreuzen → **Sichern**. Die Texte änderst du unter **Einstellungen → E-Mail-Texte**, Bereich Tennishalle.
- **Wer darf:** wer *Online-Zahlung einrichten* darf.
- **Danach:** Käufer bekommen beide E-Mails an die Adresse ihres Zugangs, sonst an die aus dem Mitgliederstamm. Die zweite verschickt der Job **Online-Zahlungen prüfen** frühestens 15 Minuten nach der Zahlung. Stornierst du die Zuordnung vorher, geht sie nicht hinaus. Der Gutschein gilt danach als versendet. Zum Start ist das ausgeschaltet.

### SumUp-Zahlungen erst mit der Auszahlung buchen
- **So geht es:** **Einstellungen → Finanzen → Online-Zahlung**, Abschnitt **1. Anbieter und Verbuchung**: **SumUp-Zahlungen in FI buchen** auf *erst mit der SumUp-Auszahlung* stellen → **Sichern**. **Sichern** steht in der Leiste am unteren Rand und gilt für alle Abschnitte der Seite.
- **Wer darf:** wer *Online-Zahlung einrichten* darf.
- **Danach:** Bezahlt jemand über SumUp, ist die Rechnung sofort bezahlt (keine Mahnung, kein Lastschrifteinzug), der Gutschein gilt, die Teilnahmegebühr ist bezahlt. In FI bucht das Portal aber noch nichts: Die Zahlung steht mit „Verbuchung mit der SumUp-Auszahlung“ in der Übersicht und kommt mit der nächsten Sammelgutschrift in den Bankimport (siehe Kapitel *FI-Belege*). Ein Verrechnungskonto braucht SumUp dann nicht. PayPal bucht immer sofort. Vorgabe ist *sofort bei der Zahlung*.

### Alle Zahlungen bei SumUp ansehen
- **So geht es:** Das Kapitel **Online-Zahlung** verweist auf die App **Finanzen → Zahlungen**; dort stehen alle Zahlungen des SumUp-Kontos (auch Kartenleser an der Theke und Zahlungslinks), PayPal und Kartenzahlungen der Theke mit Abgleich (siehe Kapitel *Zahlungen*).
- **Wer darf:** alle mit *Online-Zahlungen ansehen*.
- **Danach:** Die App öffnet sich.

### E-Mail-Text anpassen
- **So geht es:** Kapitel **E-Mail-Texte** → Text wählen → Betreff und Text mit Platzhaltern ändern → **Sichern**.
- **Wer darf:** wie Einstellung ändern.
- **Danach:** Alle künftigen E-Mails dieser Art verwenden den neuen Text.

### KI-Kosten ansehen und abrufen
- **So geht es:** Kapitel **Claude-Verbrauch** → **Zeitraum** wählen. **Kosten** ist die Summe, daneben stehen **davon Claude** und **davon OpenAI**. **Jetzt abrufen** holt den aktuellen Stand, sonst geschieht das jede Nacht.
- **Wer darf:** ansehen mit *Claude-Verbrauch ansehen*, abrufen mit dem Pflegerecht dazu (üblich: Administrator).
- **Danach:** Diagramm und Tabellen zeigen den Verbrauch je Schlüssel und Modell in Dollar. Guthaben und Prognose gelten nur für Claude. Die Kachel auf der Startseite nennt zusätzlich die Kosten von OpenAI im laufenden Monat in Euro.

![Claude-Verbrauch: Kosten gesamt, davon Claude und davon OpenAI (Testdaten)](bilder/einstellungen-ki-kosten.png)

### Zugang zu OpenAI eintragen
- **So geht es:** Auf platform.openai.com unter **Settings → Organization → Admin keys** einen Admin-Schlüssel anlegen. Im Portal: Kapitel **Claude-Verbrauch** → **Zugang zu OpenAI** → Schlüssel einfügen → **Sichern** → oben **Jetzt abrufen**. Nutzt du OpenAI auch privat, trage unter **Nur diese API-Schlüssel oder Projekte** den Schlüssel ein, mit dem n8n arbeitet.
- **Wer darf:** mit dem Pflegerecht zum Claude-Verbrauch (üblich: Administrator).
- **Danach:** Das Portal holt die von OpenAI berechneten Kosten. Der Schlüssel wird nur maskiert angezeigt. Ausgelesen (und berechnet) werden nur Belege, die jemand hochlädt oder die per E-Mail kommen. Was das Portal selbst erzeugt, etwa Hallenrechnungen, Kontoauszüge und Protokolle, geht nicht an OpenAI.

### Funktion oder App ein-/ausschalten
- **So geht es:** **Funktionen** → Schalter beim Knoten; beim Abschalten **Abschalten** bestätigen.
- **Wer darf:** Administrator mit *Funktionen des Portals ein- und ausschalten …*.
- **Danach:** Wird sofort gespeichert. Abgeschaltet ist die App bzw. Funktion für alle unsichtbar und gesperrt, auch für Administratoren; Daten und Rollen bleiben erhalten. Untergeordnete Knoten sind mit aus.

### Zeitraum im Jahr festlegen
- **So geht es:** Kalendersymbol beim App-Knoten → **Nur in einem Zeitraum des Jahres** → **Von (jedes Jahr)**, **Bis (einschließlich)** → **Sichern**; **Auf Standard zurücksetzen** stellt den ausgelieferten Zeitraum wieder her.
- **Wer darf:** wie oben.
- **Danach:** Die App erscheint jedes Jahr nur in diesem Zeitraum, außerhalb ist sie wie abgeschaltet.

### Verwaisten Eintrag entfernen
- **So geht es:** gelber Hinweis „Abgeschaltet, aber nicht mehr im Verzeichnis“ → Eintrag anklicken.
- **Wer darf:** wie oben.
- **Danach:** Der wirkungslose Schalter einer umbenannten oder entfallenen Funktion ist gelöscht.

### Handbuch öffnen / als PDF
- **So geht es:** **Hilfe und Videos** → **Handbuch öffnen** oder **Als PDF**.
- **Wer darf:** alle angemeldeten Benutzer; jeder sieht nur die Kapitel seiner Apps.
- **Danach:** Das PDF enthält genau diese Kapitel.

### Video oder PDF hinzufügen
- **So geht es:** **Hilfe** → **Einzeln hinzufügen** → Titel, Beschreibung, Apps, Reihenfolge, Video und/oder Anleitung (PDF) → **Sichern**; Datei auch per Ziehen.
- **Wer darf:** mit *Hilfe und Neuigkeiten pflegen*.
- **Danach:** Der Hilfe-Knopf der zugeordneten Apps zeigt das Video bzw. die Anleitung.

### Eintrag bearbeiten, Anleitung entfernen, löschen
- **So geht es:** Menü am Eintrag → **Bearbeiten (Titel, Beschreibung, Dateien)**, **Anleitung entfernen (Video bleibt)** oder **Löschen**.
- **Wer darf:** wie oben.
- **Danach:** Löschen entfernt den Eintrag mit Video und Anleitung.

### Neuigkeit schreiben / bearbeiten / löschen
- **So geht es:** **Neuigkeiten** → **Neuigkeit schreiben** bzw. **Bearbeiten**, **PDF entfernen**, **Löschen**.
- **Wer darf:** wie oben.
- **Danach:** Die Neuigkeit erscheint nach der Anmeldung einmal unter „Was ist neu“ bei allen, die die App sehen.

### Text zu einer automatisch erkannten neuen App
- **So geht es:** **Neuigkeiten** → bei der App **Text** → eigenen Text oder ausblenden → sichern.
- **Wer darf:** wie oben.
- **Danach:** „Was ist neu“ zeigt deinen Text statt des automatischen bzw. nichts.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Ein Kapitel der Einstellungen fehlt. | Dir fehlt das Recht dafür. |
| Eine App ist für alle verschwunden. | Sie ist unter Funktionen ausgeschaltet oder außerhalb ihres Zeitraums. |
