# Förderung von Projekten (Förderanträge als Word)

**Reiter Förderung in der App Projekte** (`/tco/projekte`, Migration `193_foerderung.sql`, Code `modules/tco/server/foerderung`, `server/src/lib/docxvorlage.ts`, Oberfläche `modules/tco/web/projekte/Foerderung.tsx` und Einstellungen `modules/tco/web/einstellungen/Foerderung.tsx`). Aus den Daten, die das Portal schon kennt, entsteht der Förderantrag oder der Verwendungsnachweis als **Word-Datei**. Was fehlt, ist im Word gelb markiert („[bitte ergänzen: …]“) und wird dort von Hand ergänzt. Word statt PDF, weil die Förderstellen unterschriebene Schreiben erwarten und Freitexte fast immer noch angepasst werden.

## Förderungen je Projekt

Ein Projekt kann mehrere Förderungen haben (z. B. Ministerium und LSVS). Je Förderung: **Förderstelle**, Programm, Aktenzeichen, **Stand** (geplant, beantragt, bewilligt, Verwendungsnachweis, ausgezahlt, abgelehnt), Beträge **beantragt / bewilligt / ausgezahlt** mit Datum, Bescheid vom, **vorzeitiger Maßnahmebeginn** (nicht nötig, im Antrag erbitten, beantragt, genehmigt mit Datum), geplante Vergabe (Text), **Frist für den Verwendungsnachweis**, eingereicht am, wer unterschreibt (leer = Projektverantwortlicher), Rückantwort an die Privatanschrift (nur dann erscheint die Privatanschrift des Unterzeichners im Schreiben), Helfer mit Namen oder nur als Summe, Beträge netto oder brutto, Notiz.

- **Zuschuss in der Finanzierung:** Mit „als Zuschuss in die Finanzierung übernehmen“ pflegt das Portal die Finanzierungsposition „Zuschuss <Förderstelle>“ (bewilligt, sonst beantragt; bei „abgelehnt“ entfernt). Ab „beantragt“ des Projekts nur, wer Projekte genehmigen darf – wie bei jeder Änderung der Kostenplanung.
- **Frist als Aufgabe:** Mit einer Frist legt das Portal am Projektthema die Aufgabe „Verwendungsnachweis einreichen (<Förderstelle>)“ an (Meilenstein am Fristtag, verantwortlich: wer unterschreibt). Sie steht im Terminplan, unter „Meine Aufgaben“ und im Vorstand; mit „eingereicht am“ ist sie erledigt, bei „abgelehnt“ entfällt sie.
- **Warnungen:** Ist eine Ausgabe auf das Projekt gebucht (FI, Projektnummer), bevor die Förderung bewilligt oder der vorzeitige Beginn genehmigt ist, warnt der Reiter – sonst kann der Zuschuss verloren gehen. Ebenso: bewilligt ohne Bescheid/Betrag, Frist überschritten oder in weniger als 30 Tagen.

**Textbausteine je Projekt:** Anlass und Ziel (leer = Beschreibung des Projekts), Baubeschreibung, Erläuterung der Finanzierung, Kommentierung der Abweichungen. Sie gelten für alle Schreiben des Projekts (`hh_projekt.foerdertexte`).

## Förderschreiben (Word)

Knopf **Förderschreiben (Word)** im Kopf des Projekts oder an der Förderung. Der Dialog wählt Förderung, Vorlage (nach der Bewilligung der Verwendungsnachweis) und Datum, zeigt eine **Prüfliste** (was das Portal einträgt, was fehlt), die Hinweise und die **Anlagen** als Vorschlag zum Bearbeiten. *Word-Datei erstellen* lädt die Datei herunter und vermerkt sie an der Förderung. Die unterschriebene Fassung (PDF oder Word) lässt sich dort **in Paperless ablegen** (Kontext „Förderschreiben“, Korrespondent = Förderstelle).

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

**Vorlagen:** Mitgeliefert sind die beiden Vorlagen des Vereins (Antrag auf Zuschuss, Fertigstellung/Verwendungsnachweis; `modules/tco/server/assets/foerderung`). Eigene Vorlagen sind normale Word-Dateien (.docx) mit Platzhaltern wie `{{verein.name}}` – dieselbe Schreibweise wie bei den E-Mail-Texten. Tabellen- und Listen-Platzhalter (`{{tabelle.kosten}}`, `{{liste.anlagen}}`) müssen allein in einem Absatz stehen; sie werden zu echten Word-Tabellen bzw. Aufzählungen. Word darf einen Platzhalter beim Tippen in mehrere Teile zerlegen, das Portal setzt ihn wieder zusammen. Unbekannte Platzhalter meldet der Upload und sie bleiben gelb markiert.

## Einstellungen → Förderung

Recht `tco.projekte:edit`. **Förderstellen** (Name, Abteilung, Anrede, Ansprechpartner, Anschrift, E-Mail, Telefon, Notiz, aktiv; vorbelegt: Ministerium für Inneres, Bauen und Sport – Sportplanungskommission, LSVS, Gemeinde Oberthal, Landkreis St. Wendel – Anschriften bitte prüfen). Eine verwendete Förderstelle lässt sich nicht löschen, nur auf „nicht mehr aktiv“ setzen. **Word-Vorlagen**: herunterladen (auch die mitgelieferten, als Ausgangspunkt), eigene hochladen (Art, optional nur für eine Förderstelle; max. 10 MB), ausblenden, löschen. Neue Vereinsfelder für die Anträge stehen unter **Verein und Bank → Angaben für Förderanträge**.

## Technik

- Tabellen `tco.foe_stellen`, `tco.foe_foerderung`, `tco.foe_vorlagen` (Word-Datei als bytea), `tco.foe_schreiben` (erstellte Schreiben, Paperless-DOKID); `hh_projekt_position.foerderung_id` für den Zuschuss.
- `server/src/lib/docxvorlage.ts`: Word ausfüllen ohne Zusatzpaket (ZIP über `lib/zip.ts`), Platzhalter über Formatwechsel hinweg, Absätze, Aufzählungen, Tabellen, gelbe Lücken. Wiederverwendbar für andere Word-Vorlagen.
- Routen: `GET/POST /projekte/:id/foerderung`, `PUT …/:fid`, `POST …/:fid/loeschen`, `PUT /projekte/:id/foerdertexte`, `POST …/:fid/vorbereiten`, `POST …/:fid/schreiben`, `POST /projekte/:id/foerderung/schreiben/:sid/ablegen`, `/foerderung/stellen`, `/foerderung/vorlagen`.
- Test `server/test/tco_foerderung.test.ts`.

Offen (Vorschläge): Textvorschläge für die Freitexte per KI, Anlagen-Mappe als ein PDF, weitere Förderstellen-Vorlagen (LSVS-Formular).
