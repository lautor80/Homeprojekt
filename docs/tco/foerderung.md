# Förderung von Projekten (Förderschreiben als PDF im TCO-Layout, auch als Word)

**Reiter Förderung in der App Projekte** (`/tco/projekte`, Migrationen `193_foerderung.sql` und `273_foerderschreiben_pdf.sql`, Code `modules/tco/server/foerderung`, `server/src/lib/docxvorlage.ts`, Oberfläche `modules/tco/web/projekte/Foerderung.tsx` und Einstellungen `modules/tco/web/einstellungen/Foerderung.tsx`, `FoerderTexte.tsx`). Aus den Daten, die das Portal schon kennt, entsteht der Förderantrag oder der Verwendungsnachweis als **PDF im TCO-Layout** (führend) oder als **Word-Datei im selben Layout**. Der feste Wortlaut steht als **Textbausteine** in den Einstellungen, projektindividuelle Angaben kommen aus dem Antrag (Förderung, Projekt, Freitexte). Was fehlt, ist gelb markiert („[bitte ergänzen: …]“). Entscheidung Torsten 27.12.2026: PDF bleibt führend, Word bleibt möglich, aber im TCO-Layout; die Freitexte bleiben am Projekt.

## Förderungen je Projekt

Ein Projekt kann mehrere Förderungen haben (z. B. Ministerium und LSVS). Je Förderung: **Förderstelle**, Programm, Aktenzeichen, **Stand** (geplant, beantragt, bewilligt, Verwendungsnachweis, ausgezahlt, abgelehnt), Beträge **beantragt / bewilligt / ausgezahlt** mit Datum, Bescheid vom, **vorzeitiger Maßnahmebeginn** (nicht nötig, im Antrag erbitten, beantragt, genehmigt mit Datum), geplante Vergabe (Text), **Frist für den Verwendungsnachweis**, eingereicht am, wer unterschreibt (leer = Projektverantwortlicher), Rückantwort an die Privatanschrift (nur dann erscheint die Privatanschrift des Unterzeichners im Schreiben), Helfer mit Namen oder nur als Summe, Beträge netto oder brutto, Notiz.

- **Zuschuss in der Finanzierung:** Mit „als Zuschuss in die Finanzierung übernehmen“ pflegt das Portal die Finanzierungsposition „Zuschuss <Förderstelle>“ (bewilligt, sonst beantragt; bei „abgelehnt“ entfernt). Ab „beantragt“ des Projekts nur, wer Projekte genehmigen darf – wie bei jeder Änderung der Kostenplanung.
- **Frist als Aufgabe:** Mit einer Frist legt das Portal am Projektthema die Aufgabe „Verwendungsnachweis einreichen (<Förderstelle>)“ an (Meilenstein am Fristtag, verantwortlich: wer unterschreibt). Sie steht im Terminplan, unter „Meine Aufgaben“ und im Vorstand; mit „eingereicht am“ ist sie erledigt, bei „abgelehnt“ entfällt sie.
- **Warnungen:** Ist eine Ausgabe auf das Projekt gebucht (FI, Projektnummer), bevor die Förderung bewilligt oder der vorzeitige Beginn genehmigt ist, warnt der Reiter – sonst kann der Zuschuss verloren gehen. Ebenso: bewilligt ohne Bescheid/Betrag, Frist überschritten oder in weniger als 30 Tagen.

**Freitexte je Projekt:** Anlass und Ziel (leer = Beschreibung des Projekts), Baubeschreibung, Erläuterung der Finanzierung, Kommentierung der Abweichungen. Sie gelten für alle Schreiben des Projekts (`hh_projekt.foerdertexte`) und werden mit dem **Editor der Protokolle** gepflegt (fett, kursiv, Farben, Markierung, Listen, Einrückung; `vorstand/FormatText.tsx`). Im PDF und im Word aus den Textbausteinen erscheinen sie formatiert, in eigenen Word-Vorlagen ohne Formatzeichen.

## Förderschreiben

Knopf **Förderschreiben** im Kopf des Projekts oder an der Förderung. Der Dialog wählt Förderung, Vorlage (nach der Bewilligung der Verwendungsnachweis) und Datum, zeigt eine **Prüfliste** (was das Portal einträgt, was fehlt), die Hinweise, die **Anlagen** als Vorschlag zum Bearbeiten und die gültigen **Vereinsunterlagen** zum Ankreuzen (`docs/tco/vereinsunterlagen.md`).

Vorlagen „… (Textbausteine, TCO-Layout)“ stehen vorn:

- **Vorschau**: das PDF ansehen, als Vorschau gekennzeichnet; es wird nichts festgehalten.
- **PDF erstellen**: lädt das PDF herunter, vermerkt es an der Förderung und legt es, wenn Paperless eingerichtet ist, gleich ab (Kontext „Förderschreiben“, Korrespondent = Förderstelle). Scheitert die Ablage, bleibt das Schreiben vermerkt und lässt sich im Reiter nachträglich ablegen.
- **Als Word-Datei**: derselbe Brief als Word im TCO-Layout zum Nachbearbeiten.

Die **unterschriebene Fassung** legt man im Reiter ab: Ist das Schreiben schon in Paperless, wird sie eine **neue Version** desselben Dokuments, sonst ein neues Dokument.

**Aufbau des Briefs** (`foerderung/pdf.ts`, `foerderung/docx.ts`): orangefarbenes Kopfband mit Art, Projekt und weißem Logo wie Rechnung und Rundschreiben, Absenderzeile und Anschrift der Förderstelle im Fensterbereich, rechts Datum und Ansprechpartner, dann die Abschnitte aus den Textbausteinen, Tabellen in den Vereinsfarben, ab Seite 2 eine Titelzeile, auf jeder Seite die Fußzeile des Vereins. Kopf, Anschrift, Datum und Fußzeile setzt das Portal; sie sind keine Textbausteine.

## Texte der Schreiben (Textbausteine)

Einstellungen → Förderung → **Texte der Schreiben** (`foerderung/textbausteine.ts`, Tabelle `tco.foe_textbausteine`). Je Schreiben (Antrag auf Zuschuss, Fertigstellung/Verwendungsnachweis) eine geordnete Liste von Abschnitten:

- **Betreff** (Pflicht, ohne Überschrift) und beliebig viele weitere Abschnitte mit **Überschrift** (leer = ohne), **neue Seite davor** und **im Schreiben** (abwählen blendet den Abschnitt aus). Reihenfolge mit den Pfeilen, eigene Abschnitte mit **Abschnitt**.
- Der Text wird mit dem Editor der Protokolle gepflegt. **Platzhalter** wie `{{verein.name}}` sind dieselben wie in den Word-Vorlagen (Knopf *Platzhalter*). Im Satz wird der Wert eingesetzt. **Allein in einer Zeile** stehen Tabellen (`{{tabelle.kosten}}`), Listen (`{{liste.anlagen}}`), mehrzeilige Angaben und die Freitexte des Projekts (`{{text.anlass}}` …). `{{unterschrift}}` lässt Platz für die Unterschrift.
- Ein gewollt leerer Wert lässt seine Zeile weg; ein Abschnitt ohne Inhalt entfällt samt Überschrift (z. B. „Anlagen“ bei geleerter Liste). Ein fehlender Wert und ein unbekannter Platzhalter stehen gelb markiert im Schreiben und in der Prüfliste.
- **Mitgeliefert** ist der Wortlaut der bisherigen Word-Vorlagen des Vereins (`STANDARD`). Mit *Texte sichern* entsteht ein eigener Satz; **Zurücksetzen** kehrt zur mitgelieferten Fassung zurück.
- **gilt für**: alle Förderstellen oder nur eine. Für eine Förderstelle gilt ihr eigener Satz, sonst der für alle, sonst der mitgelieferte.

## Platzhalter und eigene Word-Vorlagen

Was das Portal einsetzt (vollständige Liste im Kapitel Einstellungen → Förderung → *Platzhalter*):

| Bereich | Quelle |
|---|---|
| Verein | Einstellungen → Verein und Bank (Name, Anschrift, Telefon, E-Mail, Vereinszweck, Gründungsjahr, Vereinsregister, Sportanlage mit Eigentumsverhältnissen) |
| Empfänger | Förderstelle (Name, Abteilung, z. Hd., Anschrift) |
| Unterschrift | Mitglied (Name, Anschrift nur bei Rückantwort privat, Telefon, E-Mail), Funktion aus den Ressorts des Vorstands |
| Mitglieder | Bestand am 1.1. nach Altersgruppen und Geschlecht (wie LSVS-Bestandsmeldung) |
| Mannschaften | Mannschaftsmeldung nach Konkurrenz |
| Gemeinnützigkeit | Einstellungen → Finanzen → Zuwendungsbestätigungen (Finanzamt, Bescheid), mit Warnung bei veraltetem Bescheid |
| Beschluss | Beschluss im Tagesordnungspunkt des Projekts, sonst Umlaufbeschluss, sonst Genehmigung des Projekts |
| Termine | Vorgänge des Projekts (ohne die Frist-Aufgaben) |
| Kosten, Finanzierung | Kostenplanung je Vorgang, Eigenmittel, Zuschüsse, Eigenleistung als unbarer Wert |
| Ist (Nachweis) | FI-Buchungen mit der Projektnummer, Abweichungen zum Plan, bestätigte Helferstunden |

**Eigene Word-Vorlagen** (z. B. das Formular einer Förderstelle) bleiben möglich und stehen im Dialog hinter den Textbausteinen; daraus entsteht eine Word-Datei im Layout der Vorlage. Die beiden früheren Word-Vorlagen des Vereins (`modules/tco/server/assets/foerderung`) stehen nicht mehr zur Auswahl, lassen sich aber in den Einstellungen als Ausgangspunkt herunterladen. Eigene Vorlagen sind normale Word-Dateien (.docx) mit Platzhaltern wie `{{verein.name}}`. Tabellen- und Listen-Platzhalter (`{{tabelle.kosten}}`, `{{liste.anlagen}}`) müssen allein in einem Absatz stehen; sie werden zu echten Word-Tabellen bzw. Aufzählungen. Word darf einen Platzhalter beim Tippen in mehrere Teile zerlegen, das Portal setzt ihn wieder zusammen. Unbekannte Platzhalter meldet der Upload und sie bleiben gelb markiert.

## Einstellungen → Förderung

Recht `tco.projekte:edit`. **Förderstellen** (Name, Abteilung, Anrede, Ansprechpartner, Anschrift, E-Mail, Telefon, Notiz, aktiv; vorbelegt: Ministerium für Inneres, Bauen und Sport – Sportplanungskommission, LSVS, Gemeinde Oberthal, Landkreis St. Wendel – Anschriften bitte prüfen). Eine verwendete Förderstelle lässt sich nicht löschen, nur auf „nicht mehr aktiv“ setzen. **Texte der Schreiben** (siehe oben). **Eigene Word-Vorlagen**: herunterladen (auch die mitgelieferten, als Ausgangspunkt), eigene hochladen (Art, optional nur für eine Förderstelle; max. 10 MB), ausblenden, löschen. Neue Vereinsfelder für die Anträge stehen unter **Verein und Bank → Angaben für Förderanträge**.

## Technik

- Tabellen `tco.foe_stellen`, `tco.foe_foerderung`, `tco.foe_textbausteine` (Texte der Schreiben, je Art und optional je Förderstelle), `tco.foe_vorlagen` (Word-Datei als bytea), `tco.foe_schreiben` (erstellte Schreiben mit Format PDF/WORD, Paperless-DOKID); `hh_projekt_position.foerderung_id` für den Zuschuss.
- `foerderung/brief.ts`: setzt die Werte in die Abschnitte ein und liefert den Brief als Teile (formatierter Text, Tabelle, Unterschrift) – reine Logik. `pdf.ts` druckt ihn mit `pdf/formatiert.ts` (wie Protokolle und Rundschreiben), `docx.ts` baut die Word-Datei ohne Vorlage (Kopfband als Tabelle im Kopf der ersten Seite, Logo als Bild).
- `server/src/lib/docxvorlage.ts`: Word ausfüllen ohne Zusatzpaket (ZIP über `lib/zip.ts`), Platzhalter über Formatwechsel hinweg, Absätze, Aufzählungen, Tabellen, gelbe Lücken. Wiederverwendbar für andere Word-Vorlagen.
- Routen: `GET/POST /projekte/:id/foerderung`, `PUT …/:fid`, `POST …/:fid/loeschen`, `PUT /projekte/:id/foerdertexte`, `POST …/:fid/vorbereiten`, `POST …/:fid/schreiben` (`vorlage` = `tb:ANTRAG`/`tb:NACHWEIS` oder eine Word-Vorlage, `format` PDF/WORD, `vorschau`), `POST /projekte/:id/foerderung/schreiben/:sid/ablegen`, `/foerderung/stellen`, `GET/PUT /foerderung/textbausteine`, `POST /foerderung/textbausteine/zuruecksetzen`, `/foerderung/vorlagen`.
- Test `server/test/tco_foerderung.test.ts`.

Offen (Vorschläge): angekreuzte Vereinsunterlagen als Seiten an das PDF hängen (Anlagen-Mappe), Textvorschläge für die Freitexte per KI, weitere Förderstellen-Vorlagen (LSVS-Formular).
