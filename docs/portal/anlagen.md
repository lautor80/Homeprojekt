# Anlagen: eine Darstellung in allen Anwendungen

Stand 14.12.2026 · Entscheidung Torsten: Anlagen sehen überall so aus wie beim **Umlaufbeschluss**, und Dateien kommen überall
per **Drag & Drop** dazu. Das gilt für jede Anwendung, die Dateien oder Links an einem Objekt führt.

## Die Darstellung

Komponente `web/src/components/AnlagenRahmen.tsx` (`@core/components/AnlagenRahmen`), Styles `anlagen.css`:

1. **Rahmen „Anlagen (n)“**: eine `Section` mit Zähler. Die Überschrift darf passen („Dateien und Links zur Aufgabe“), der Aufbau nicht.
2. **Liste**, je Eintrag eine Zeile:
   - Symbol: Büroklammer für Dateien, Kette für Links.
   - Name als Link. Er öffnet die Datei bzw. das Link-Ziel in einem neuen Tab.
   - Ablage-Symbol: in Paperless bzw. Immich abgelegt, oder Ablage gescheitert mit dem Grund im Tooltip (`AblageSymbol`).
   - Größe der Datei, grau.
   - Herkunft bzw. Zusatz, grau, z. B. „aus Thema „…““, „Vorgang „…““, „zur Aufgabe „…““ oder wer die Anlage abgelegt hat.
   - Entfernen (X), nur wenn die Anlage hier entfernt werden darf.
3. **Ablagefläche** „Dateien hierher ziehen, klicken oder Strg+V“ (`AblageFlaeche` aus `@core/ablage`, kompakt).
   Daneben **„Scannen“** (20.12.2026, `scannen`, im Rahmen Standard an): Seiten mit der Kamera fotografieren, ordnen, drehen
   und als **ein mehrseitiges PDF** ablegen (`web/src/components/ScanDialog.tsx`, PDF aus `web/src/scan-pdf.ts` mit pdf-lib,
   nachgeladen). Blattränder gerade ziehen (Standard an): Ecken automatisch finden und perspektivisch entzerren
   (`web/src/scan-ecken.ts`, reines JS: Otsu-Schwelle, größte helle Fläche, konvexe Hülle, größtes Viereck, Homographie;
   Canvas-Teil `web/src/scan-bild.ts`), Ecken je Seite von Hand nachziehbar. Wahlweise „Einzelne Bilder“ (JPEG je Seite). Das Ergebnis geht über dasselbe Ziel wie eine hineingezogene
   Datei, also nach Paperless. Am Handy öffnet der Knopf sofort die Rückkamera (`capture="environment"`), am PC den Dialog.
   `AblageFlaeche scannen` nur bei Ablagen setzen, die Dokumente annehmen (nicht bei CSV-Importen, Logos). Außerhalb des
   Rahmens gesetzt bei: Dokumenten-Upload (wenn PDF erlaubt), Mitglieder-Dokumente, Transport-Auftrag und -Kontakt.
   Der Knopf selbst ist `ScanKnopf` aus `@core/ablage`; Dialog und Kamera-Eingabe hängen am `AblageProvider` (`scannen()`),
   damit sie bleiben, wenn der Knopf verschwindet (am Handy klappt nach dem Foto die Navigation zu); er steht auch unter der Ablagebox der Navigation (TCO,
   `upload/Ablage.tsx`) und legt dort wie das Feld ab: beim Objekt der Seite, sonst mit Voreinstellung.
4. **„Link verknüpfen“**: zwei Felder (Adresse, Bezeichnung), *Hinzufügen*.
   Daneben **„Paperless-Dokument verknüpfen“** (17.12.2026): eingebettete Livesuche (`WebModule.anlagenLinkSuche`). Der gewählte
   Treffer geht über dasselbe `verknuepfen` wie ein Link – keine Kopie.
   **Im Kontext der App** (20.12.2026, Torsten): Es gilt nur die Suche des Moduls, zu dem die Seite gehört (erster Pfadteil,
   `modulVonPfad` in `web/src/modules.ts`, oder Eigenschaft `modul`) – nie die eines anderen Moduls. Auf allgemeinen Seiten
   (Startseite, z. B. Aufgabe aus dem Arbeitsvorrat) gilt wie bisher die erste Suche, die der Benutzer nutzen darf. Jedes Modul sucht in
   seinem eigenen Paperless:
   - **TCO**: `dokumentsuche/LinkSuche.tsx`, Link auf `/api/m/tco/dokumentsuche/dokument/<id>`, Öffnen mit Rechteprüfung der
     Suchbereiche, Recht `tco.dokumentsuche:display`.
   - **Vermietung**: `modules/miete/web/PaperlessSuche.tsx` (privates Paperless, Anbindung `miete.paperless`), Adresse
     `/api/m/miete/paperless/<id>/datei`; der Server erkennt sie (`paperlessIdAusLink`) und legt ein Paperless-Dokument an, keinen
     Link. Recht `miete.versorgung:display` oder `miete.kosten:display`.
   - Ein Modul ohne `anlagenLinkSuche` zeigt den Knopf nicht. Transport hat keinen Anlagen-Rahmen; dort steckt dieselbe Suche
     (Paperless von Euroflex) direkt in den Dokumenten zum Auftrag (`AuftragDokumente.tsx`).
   Neue Module: eigene Such-Route mit Antwort `{ treffer, hinweis }` (Kern `server/src/lib/paperless-volltext.ts`) und die
   Oberfläche `@core/components/PaperlessSuche` mit `quelle`/`ansehen`.
5. **Hinweis**, grau: „Dateien gehen nach Paperless, das Portal speichert nur die Verknüpfung.“ (`ANLAGEN_HINWEIS`), bei Bedarf
   mit einem Satz zum Bezug („Die Anlagen gehören zum Thema.“).

Darüber hinaus nimmt die **ganze Seite bzw. der ganze Dialog** Dateien an, per Hineinziehen und mit Strg+V (`seitenZiel`, Standard an).
Zeigt eine Seite zwei Rahmen, hat nur der eigentliche Ablageort `seitenZiel`. Ein Rahmen, der nur Referenzen zeigt, bekommt
`seitenZiel={false}` und kein `hochladen`.

## Regeln

- **Keine eigene Anlagenliste mehr bauen.** Neue Anwendungen nutzen `AnlagenRahmen`; der Rahmen kennt keine Routen, die
  Anwendung gibt `hochladen`, `verknuepfen` und je Anlage `entfernen` als Funktionen mit.
- **Ohne Schreibrecht oder abgeschlossen**: `hochladen` und `verknuepfen` weglassen. Dann ist der Rahmen reine Anzeige ohne
  Ablagefläche und ohne Hinweis.
- **Referenzen statt Kopien**: Gehört eine Anlage einem anderen Objekt (z. B. dem Thema), zeigt die Anwendung sie mit Herkunft an.
  Sie darf sie nicht kopieren und nicht entfernen; entfernt wird dort, wo die Anlage liegt.
- **Vormerken** bei neuen Objekten (Thema parken, Umlauf starten): Die Anwendung hält die Dateien im Zustand und gibt sie als
  Einträge ohne `href` mit `entfernen` aus. Angelegt werden sie mit dem Speichern.
- Ablage nach Paperless und Immich: [Dateiablage](dateiablage.md).

## Wo umgesetzt

| Anwendung | Datei | Bemerkung |
|---|---|---|
| Umlaufbeschluss (Vorbild) | `modules/tco/web/vorstand/UmlaufAnlagen.tsx` | Anlagen des Themas; im Start-Dialog vorgemerkt |
| Thema (Themenparkplatz) | `modules/tco/web/vorstand/Themen.tsx` | beim neuen Thema vorgemerkt |
| Aufgabe (Vorstand, Meine Aufgaben) | `modules/tco/web/vorstand/AufgabeDetail.tsx` | zweiter Rahmen „zum Thema“ nur Anzeige |
| Projekt | `modules/tco/web/projekte/Projektplanung.tsx` | eigene Anlagen am Projektthema; Anlagen der Themen und Vorgänge als Referenz |
| Checkliste | `modules/tco/web/checklisten/ChecklistenZusatz.tsx` | Checkliste und Punkt |
| Versorgungsvertrag (Vermietung und Zählerstände des Vereins) | `web/src/components/zaehler/Versorgung.tsx` | beim neuen Vertrag vorgemerkt (Dateien und Links); abgelegte PDFs werden ausgelesen und belegen den Vertrag vor |
| LSVS-Bestandsmeldung | `modules/tco/web/lsvs/Bestandsmeldung.tsx` | Bestätigung des LSVS am Lauf (Reiter „Läufe“); eigener Ablagekontext `lsvs.bestaetigung` |
| Vereinskalender, Bilder | `modules/tco/web/kalender/Bilder.tsx` | Kacheln mit Miniatur (`bild` je Anlage), nur Bilder (`accept`), Ablage in Immich statt Paperless |
| Vereinsunterlagen (Einstellungen) | `modules/tco/web/unterlagen/Vereinsunterlagen.tsx` | je Unterlage eine Datei; bei der neuen Unterlage vorgemerkt; „Paperless-Dokument verknüpfen“ setzt die Verknüpfung |

Noch mit eigener Darstellung (umstellen, wenn die Anwendung angefasst wird):

- Sitzung und Tagesordnungspunkt (`Sitzung.tsx`): Versionen, Protokoll, TOP-Bezug.
- Mitglieder-Dokumente (`mitglieder/Dokumente.tsx`): fragt je Datei den Dokumenttyp ab.
- Transport-Auftrag (`transport/web/AuftragDokumente.tsx`): zerlegt E-Mails (.eml), Ablageordner.
- Miete-Kosten, FI-Belege: Belege mit Zuordnung.

Die Prüfung `server/test/anlagen_rahmen_regel.test.ts` stellt sicher, dass die umgestellten Anwendungen beim Rahmen bleiben.
