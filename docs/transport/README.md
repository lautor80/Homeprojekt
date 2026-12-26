# Modul `transport` (Euroflex-Auftragsverwaltung)

Portierung der abap2UI5-App `Z2UI5_CL_EU_AUFTRAG` mit der Logik aus `ZCL_EU_AUFTRAG`.
Einschalten mit `PORTAL_MODULES=transport` in der `.env`. Gotenberg wird dafür **nicht** gebraucht:
Rechnung, Lieferschein und Transportauftrag werden per Code (PDFKit) erzeugt. **Transportauftrag** (#170): im Kopf Auftrags-Nr. mit dem Hinweis „Bitte immer auf der Rechnung angeben“ und Datum (Kennzeichen und Ladenummer entfallen – die Ladenummer steht weiter bei der Beladestelle); Frachtpreis ist der **Frachtpreis VK** (Preis des Unternehmers; *EK* ist der Preis des Kunden und geht in die Rechnung); am Ende die **Auftragsbedingungen** aus *Stammdaten → Firma* (Absätze durch Leerzeile, Migration 007 belegt sie mit den Euroflex-AGB vor).

**Anwenderhandbuch** (seit 21.12.2026): Bedienung für Disposition und Buchhaltung in `modules/transport/anwenderhandbuch/` (9 Kapitel, Knopf „Hilfe“ in jeder App, PDF unter Hilfe und Videos) – wer eine Euroflex-App ändert, passt im selben Pull Request ihr Kapitel an. Details: `docs/portal/anwenderhandbuch.md`, Abschnitt „Euroflex“.

Die einzelnen Funktionen stehen je in einer eigenen Datei in diesem Ordner (51 Dateien, alphabetisch nach Thema).

Berechtigungen: `transport.auftraege:display|edit`, `transport.rechnungen:create`, `transport.versand:execute`,
`transport.kontakte:edit`, `transport.stammdaten:edit`, `transport.import:execute`.

## Übernahme aus SAP: Import und Neuaufbau (#121)

Reiter *Euroflex → Stammdaten → Datenimport* (direkt: `/transport/stammdaten?tab=IMPORT`). Alle CSV-Dateien des SAP-Exports auf einmal ablegen;
jede Datei wird am **Spaltenkopf** erkannt (Dateiname egal, Kodierung UTF-8 oder Windows-1252, Semikolon).

| SAP-Datei | Ziel im Portal | Neuaufbau |
|---|---|---|
| `Aufträge.csv` (ZEU_AUFTRAG) | `transport.auftraege` | Pflicht, wird geleert |
| `Aufträge_POs.csv` (ZEU_AUFTAG_POS) | `transport.stops` | Pflicht, wird geleert |
| `Adressen.csv` (ZEU_ADRESSEN) | `transport.adressen` | Pflicht, wird geleert |
| `ZEU_TRAEGER.csv` | `transport.traeger` | Pflicht, wird geleert |
| `ZEU_PRODUKTE.csv` | `transport.produkte` | optional, wird nur geleert, wenn die Datei dabei ist |
| Wertelisten (DD07T der Domänen ZEU_LADEART/-GUT/-WEISE/ZEU_PALETTENTAUSCH) | `transport.werte` | optional, wird nur geleert, wenn die Datei dabei ist |
| `ZEU_RGNRKREIS.csv` (GJAHR, TYP, NUMMER) | `core.number_ranges` (`TRANSPORT_AUFTRAG` = Typ A, `TRANSPORT_RECHNUNG` = Typ R; andere Typen werden ignoriert) | Nummernkreise werden **genau** auf den SAP-Stand gesetzt (mindestens die höchste importierte Nummer) |
| `ZEU_DOSSIER`, `ZEU_LADEGUT_T`, `ZGN_ALV_FIELDS`, `ZGN_CUST` | – | werden erkannt und als „nicht benötigt“ übersprungen (Altbestand, ALV-Spaltentexte, SAP-GUI-Druckpfade; Ladegut kommt aus der Werteliste) |

- **Import (Standard):** Nur neue Schlüssel werden angelegt, vorhandene Sätze bleiben unverändert (leere Adressen
  werden ergänzt), Nummernkreise werden nur hochgezogen.
- **Neuaufbau** (Kästchen im Reiter, Sicherheitsabfrage mit Pflicht-Begründung): In **einer** Transaktion werden die
  Tabellen per `TRUNCATE` geleert und komplett aus den Dateien angelegt. Schlägt etwas fehl, bleibt alles wie vorher.
  Die Prüfung zeigt vorher, wie viele Sätze gelöscht werden und wie viele im Portal erfasste Aufträge **nicht** in der
  Datei stehen (sie gehen verloren). Verknüpfungen Auftrag ↔ Paperless-Dokument bleiben für Aufträge erhalten, die in
  der Datei wieder vorkommen; die Dokumente selbst bleiben in Paperless. Änderungsbeleg mit Aktion `IMPORT_NEUAUFBAU`.
  Vorher eine Sicherung ziehen (*Administration → System → Sicherung*, Bereich Euroflex).
- API: `POST /api/m/transport/import/pruefen` bzw. `/import/ausfuehren` mit
  `{ dateien: [{ name, data (Base64) }], modus: 'neu' | 'ersetzen', reason }` (Recht `transport.import:execute`, bis 20 Dateien).

## Ablageordner auf dem PC (#121)

Ausdrucke und Dateien können zusätzlich in einem **Ordner auf dem PC** abgelegt und von dort geöffnet werden
(z. B. im OneDrive-Ordner „Aufträge und Co“). Einrichten: *Aufträge → Ablageordner → Ordner wählen* (für jeden, der Aufträge sieht) oder
*Einstellungen → Euroflex → Firma und Bank → Mein Ablageordner auf diesem PC*.

- **Je Benutzer:** Jeder Benutzer legt seinen eigenen Ordner fest – der Verweis liegt im Browser unter einem Schlüssel je Benutzer
  (`modules/transport/web/ordner-schluessel.ts`), auch wenn sich mehrere einen PC teilen. Wer noch keinen eigenen gewählt hat, nutzt
  den bisher gemeinsamen Ordner des PCs weiter; „Nicht mehr verwenden“ gilt nur für den Benutzer selbst.
- **Ablage ohne Paperless:** Euroflex legt nur in seinem **eigenen** Paperless ab (*Administration → Schnittstellen → Paperless-ngx Euroflex*).
  Ist dort nichts eingetragen, landet nichts in Paperless – auch nicht im Paperless von TC Oberthal (der frühere Übergang ist entfernt);
  der Ablageordner ist dann die einzige Ablage. Jeder Ausdruck liegt unter `<Ordner>\<Jahr des Auftrags>\<Auftragsnummer>\`, eine
  Rechnung im Ordner **jedes** ihrer Aufträge (Sammelrechnung). Kommt ein Druck nicht im Ordner an (kein Ordner festgelegt, Zugriff nicht
  erteilt, Browser ohne Ordnerzugriff), steht das als Meldung in der Vorschau bzw. am Auftrag.
- **Kopf der Ausdrucke:** Das Firmenlogo aus den Einstellungen (*Erscheinungsbild → Euroflex „Ausdrucke“*) steht oben rechts (rechtsbündig, 96 × 16 mm bei 6:1); die Rechnung zeigt die Route als zwei Spalten ohne Pfeil,
  lange Ortsnamen werden vor der nächsten Spalte gekürzt.
- **Rechnungsnummer auf der Rechnung:** ausgeschrieben als „Rechnungsnummer“ (vorher „Rechnungs-Nr.“, das DATEV beim Belegimport nicht erkannte) –
  oben rechts im Infoblock und zusätzlich groß rechts neben dem Titel „Rechnung“/„Sammelrechnung“ (`RECHNUNGSNUMMER`, `titel()` in
  `modules/transport/server/pdf/layout.ts`; Test `server/test/transport_rechnungsnummer.test.ts`).

- Aufbau: `<Ordner>\<Jahr>\<Auftragsnummer>\` – der Auftragsordner wird bei der **Anlage** des Auftrags erzeugt.
- **Drucken** (Transportauftrag, Lieferschein, Rechnung – auf der Auftragsseite und in der Liste, auch direkt nach
  Einzel-/Sammelrechnung) speichert das PDF in den Auftragsordner und zeigt die gespeicherte Datei in der Vorschau;
  eine Sammelrechnung landet in jedem beteiligten Auftragsordner. Gleichnamige Dateien werden überschrieben.
- **Drag & Drop / Strg+V** im Abschnitt *Dokumente* des Auftrags legt die Dateien im Auftragsordner ab (und wie bisher
  in Paperless, wenn eingerichtet). Darunter listet *Ablageordner* alle Dateien des Ordners; ein Klick öffnet sie aus dem Ordner.
- **E-Mail aus Outlook hineinziehen (.eml):** Eine E-Mail-Datei (`.eml`, z. B. aus dem neuen Outlook oder Outlook im Web in den
  Abschnitt *Dokumente* gezogen) wird im Browser zerlegt: Ihre **Anhänge** landen einzeln im Auftragsordner und – wenn eingerichtet –
  in Paperless (dem Auftrag zugeordnet); die E-Mail selbst wird nur im Auftragsordner abgelegt. Eingebettete Bilder der Nachricht
  (Signatur, Logos) und `winmail.dat` werden übersprungen, weitergeleitete E-Mails im Anhang bleiben eine `.eml`, gleiche Dateinamen
  bekommen „(2)“. Die Meldung nennt Betreff und Anhänge. Code `modules/transport/web/eml.ts` (ohne Server, ohne Zusatzpaket),
  Test `server/test/transport_eml.test.ts`. Outlook-Dateien im eigenen Format (`.msg`) werden nicht zerlegt, sondern wie bisher als Datei abgelegt.
- **E-Mail mit Anhängen…** (Abschnitt *Dokumente*, Recht `transport.versand:execute`): Vorlage Transportauftrag / Lieferschein /
  Rechnung (Texte aus *Stammdaten → E-Mail-Texte*, Empfänger wie beim Versenden aus der Liste) oder freier Text – Empfänger,
  Betreff und Nachricht anpassbar; Anhänge aus dem Ablageordner und aus Paperless per Häkchen wählen (passende Dateien sind
  vorausgewählt). *Entwurf öffnen* erzeugt eine E-Mail-Datei (`.eml`, Kopf `X-Unsent: 1`) mit den Anhängen, die sich im
  Standard-Mailprogramm als neuer Entwurf öffnet (Outlook mit „Senden“; sonst in den Downloads anklicken – in Chrome/Edge
  „Dateien dieses Typs immer öffnen“). *Ohne Anhänge* öffnet direkt per `mailto:` (Browser können über `mailto:` keine Anhänge übergeben).
- **Senden über Outlook 365** (#235, nur Euroflex): Ist die Anbindung *Administration → Schnittstellen → Anbindungen → Euroflex E-Mail-Versand
  (Outlook 365, n8n)* eingerichtet, zeigt derselbe Dialog **Senden** und **Entwurf in Outlook** sowie das Feld *CC*.
  *Senden* verschickt die gewählten Anhänge in einer E-Mail an den Empfänger und parallel – als eigene E-Mail mit gleichem Inhalt
  und gleichen Anhängen – an die **feste zweite Adresse** der Anbindung. Gesendet wird über den n8n-Workflow
  [`docs/n8n/euroflex-mailversand.json`](../n8n/euroflex-mailversand.json) und Microsoft Graph aus dem **Outlook-365-Postfach
  des angemeldeten Benutzers** (Zuordnung `benutzername=adresse` in der Anbindung, sonst die E-Mail-Adresse des Benutzers); die
  E-Mails liegen dort unter *Gesendete Elemente*. *Entwurf in Outlook* legt sie nur als Entwürfe ab. Ordnerdateien lädt der
  Browser hoch, Paperless-Dokumente holt der Server (nur dem Auftrag zugeordnete); Höchstgröße je Vorgang in der Anbindung
  (Standard 10 MB). Schlägt nur eine der beiden E-Mails fehl, sendet *Rest senden* nur diese. Jede E-Mail steht im
  E-Mail-Protokoll (Anwendung „Euroflex“, Vorgang = Auftragsnummer; Inhalt wird nicht gespeichert, kein „Erneut senden“).
  Einrichtung samt Outlook-365-Berechtigung (App-Registrierung in Microsoft Entra, Zugangsdaten in n8n):
  [`docs/n8n/EUROFLEX-MAILVERSAND.md`](../n8n/EUROFLEX-MAILVERSAND.md). API: `GET /api/m/transport/mail/info`,
  `POST /api/m/transport/auftraege/:nr/mail` mit `{ modus: 'senden' | 'entwurf', an, cc, betreff, text, dateien: [{ name, inhalt (Base64) }],
  dokumente: [Paperless-ID], nur?: ['kunde' | 'kopie'] }` (Recht `transport.versand:execute`). Der Workflow ist in der CI auf
  Aufbau und Logik geprüft, aber nicht gegen ein echtes Postfach gelaufen.
- **Versenden aus der Auftragsliste** (Transportauftrag, Lieferschein, Rechnung): *E-Mail öffnen* erstellt ebenfalls einen solchen
  Entwurf mit Empfänger, Betreff, Standardtext und dem **PDF als Anhang** (bei Rechnungen die ZUGFeRD-Rechnung); *ohne Anhang*
  öffnet das Mailprogramm wie bisher per `mailto:`. *PDF herunterladen* und *E-Rechnung (XML)* bleiben daneben.
  Direkt öffnen: Eine Webseite darf keine Programme starten – nach dem ersten Download erklärt der Dialog die einmalige Einstellung
  „Dateien dieses Typs immer öffnen“ (Strg+J → ⋯ beim .eml-Eintrag); danach öffnet sich jeder Entwurf sofort. Zusätzlich übergibt
  *Teilen…* (Chrome/Edge unter Windows, Web Share API) Text und Anhänge über die Windows-Freigabe direkt an Outlook bzw. Mail;
  der Empfänger liegt dann in der Zwischenablage.
- Technik: File System Access API – nur **Microsoft Edge / Google Chrome**. Der Ordner wird je PC und Browser gemerkt
  (IndexedDB, nichts auf dem Server). Nach einem Browser-Neustart fragt der Browser beim ersten Druck einmal nach dem Zugriff.
  Ist kein Ordner gewählt oder der Zugriff verweigert, läuft alles wie bisher (nur Vorschau/Download).

## Regeln für Buchhaltungs-/Belegobjekte

- **Ohne MwSt** (#121, Migration `006_steuerbefreiung.sql`): Ist *MwSt berechnen* aus, wählt man den Grund –
  *Übergang der Steuerschuld auf den Leistungsempfänger (Reverse Charge)* oder *Umsatzsteuerfreier Transport in ein Drittland
  gem. § 4 Nr. 3 Buchst. a Unterbuchstabe aa UStG* (Feld `steuerbefreiung` = `RC` | `DRITTLAND`). Der Text steht wie bisher
  unter dem Rechnungsbetrag (bei gemischten Sammelrechnungen je Grund eine Zeile) und als Befreiungsgrund in XRechnung/ZUGFeRD
  (Kategorie AE bzw. E). Altaufträge ohne Wahl werden wie bisher aus dem Land des Rechnungsempfängers abgeleitet; mit MwSt wird
  der Grund verworfen. Der Grund bleibt auch **nach der Faktura korrigierbar** (ändert nur Text/Steuerkategorie, nicht die
  Beträge); Rechnung und E-Rechnung werden beim nächsten Druck/Abruf mit dem neuen Text erzeugt.
  Auf der Objektseite stehen die beiden Gründe als zwei Schaltflächen nebeneinander (**Reverse Charge** | **Drittland**),
  darunter der vollständige Text der Rechnung. Die Datumsfelder der Stops (Zeitvorgabe Laden/Entladen) haben eine feste
  Breite und zeigen das Datum vollständig; das Zeitfeld nimmt den Rest der Zeile bzw. rückt bei wenig Platz darunter.

- **Speichern schließt den Auftrag:** Nach *Speichern* – bei der Anlage wie beim Ändern – springt das Portal zurück in die
  Auftragsliste (Filter und Suche bleiben erhalten); die Meldung nennt die Auftragsnummer.
- **Auftragsanlage:** Nach *Sichern* eines neuen Auftrags springt das Portal zurück in die Auftragsliste (Filter und Suche bleiben
  erhalten); die Meldung nennt die neue Auftragsnummer. Beim Ändern eines bestehenden Auftrags bleibt man im Auftrag.
- **Empfänger „laut LFS“:** Bei der Auftragsanlage sind *Firma* und *Straße* des Empfängers (erster Stop) mit „laut LFS“
  (laut Lieferschein) vorbelegt; bei Bedarf einfach überschreiben.
- **Rechnung entfernen** (#170, Recht `transport.rechnungen:delete` „Rechnungen entfernen (Aufträge wieder offen)“, Rollenpflege → Euroflex → Aufträge):
  Auftragsliste → fakturierte Aufträge auswählen → *Rechnung entfernen*. Der Dialog nennt die betroffenen Rechnungen und Aufträge (bei einer
  Sammelrechnung werden **alle** ihre Aufträge wieder offen) und verlangt einen Grund; Rechnungsnummer und Fakturadatum werden gelöscht
  (`POST /rechnungen/entfernen`, Änderungsbeleg `RECHNUNG_ENTFERNT`). Die Nummer wird nicht neu vergeben; versendete oder in Paperless
  abgelegte Rechnungen bleiben dort bestehen.
- **Rechnung korrigieren** (Recht `transport.rechnungen:create`): Fakturierte Aufträge lassen sich wieder öffnen und bearbeiten – die
  **Rechnungsnummer bleibt gleich**. Im Auftrag *Rechnung korrigieren* (oder in der Auftragsliste fakturierte Aufträge auswählen →
  *Rechnung korrigieren*), dann einen **Vermerk** angeben, der die Änderung erklärt. Geöffnet wird immer die ganze Rechnung (bei einer
  Sammelrechnung alle ihre Aufträge); Nummer und Rechnungsdatum werden vorgemerkt (`faktura_reserviert`, `fakturadatum_reserviert`,
  Migration `021_rechnung_korrektur.sql`), ein erfasster Zahlungseingang bleibt. Der Auftrag ist danach voll bearbeitbar; die Liste zeigt
  „*Nummer* in Korrektur“, der Auftrag einen Hinweis mit dem Vermerk. *Speichern und Rechnung erzeugen* im Auftrag bzw. *Einzelrechnungen* in
  der Liste vergibt wieder **dieselbe Nummer mit demselben Rechnungsdatum** (Sammelrechnung vollständig, auch nicht ausgewählte Aufträge) und
  öffnet die PDF-Vorschau zum Neudruck. Der Vermerk steht als „Korrigierte Rechnung vom TT.MM.JJJJ: …“ hervorgehoben über den Positionen
  der PDF-Rechnung und als Hinweis (Note) in XRechnung/ZUGFeRD; in Paperless kommt der Neudruck als neue Version an dasselbe Dokument.
  Solange eine Rechnung in Korrektur ist, kann der Auftrag nicht ohne Rechnung abgeschlossen oder zusammengeführt werden; *Rechnung entfernen*
  verwirft die Korrektur samt vorgemerkter Nummer. Routen `POST /rechnungen/korrigieren` (mit `pruefen`), `POST /rechnungen`; Änderungsbeleg
  `RECHNUNG_ZUR_KORREKTUR_GEOEFFNET` mit dem Vermerk als Grund. Logik `modules/transport/server/rechnung-korrektur.ts`,
  Tests `server/test/transport_rechnung_korrektur.test.ts` und `transport.test.ts`.
- **Fakturierte Aufträge** (#121) sind gesperrt: Die Objektseite zeigt alle Felder schreibgeschützt, der Server
  übernimmt bei `PUT /auftraege/:nr` nur noch **Dokumente fehlen** (Schalter Ja/Nein) und die **Besonderheiten**.
  Dokumente können weiterhin zugeordnet und gelöst werden.

- Gebuchte Belege nie ändern: **Storno = Gegenbeleg** mit Verweis auf den Originalbeleg, Aktion `STORNO`
  und Pflicht-Begründung (`change(req, fn, { action: 'STORNO', reason })`).
- Belegnummern über `core.next_number('<id>', <jahr>)` – die Nummer wird nur verbraucht, wenn die
  Transaktion erfolgreich ist (lückenlos).
- Vier-Augen-Prinzip später: getrennte Berechtigungen (z. B. `:erzeugen` / `:freigeben`) anlegen und
  über Rollen trennen – kein Umbau nötig.

**Aufbau der Apps, Einstellungen und Schnittstellen (#232):** Prüfung aller 54 Apps auf stimmige Anordnung mit Empfehlungen, Skizzen und Entscheidungsliste (eine App „Einstellungen“ mit Kapiteln je Anwendung, Bereich „Schnittstellen“ mit einem Reiter je Schnittstelle, doppelt gepflegte Angaben) – [docs/aufbau-pruefung-2026-11-14.md](../aufbau-pruefung-2026-11-14.md). Reine Analyse, am Programm ist dafür nichts geändert. Vorgaben für den Umbau: Paperless mit eigenem Zugang je Bereich (S5), jedes Ereignis im Arbeitsvorrat (V1–V3), jede Funktion vom Administrator abschaltbar (F1). **Eine App „Schnittstellen“ (S1 – Stufe 1 bis 3 umgesetzt):** *Administration → Schnittstellen* hat einen Reiter je Schnittstelle (Paperless, E-Mail, EP3, Trainerstunden, Schulferien, Nextcloud, API-Schlüssel); in jedem Reiter steht je Bereich ein Block mit dem Zugang, bei Paperless darunter die Ablageregeln.

Die bisherigen Apps *Anbindungen*, *Paperless-Zuordnung* und *API-Schlüssel* sind darin aufgegangen (alte Adressen springen in den Reiter, `?tab=paperless`, `?tab=api`). Den Reiter einer Anbindung nennt der Server (`VerbindungDef.reiter`); Seite `web/src/pages/SchnittstellenPage.tsx`, Baustein für einen Zugang `web/src/pages/Verbindung.tsx`. Apps lassen sich als Reiter einbetten (`<Eingebettet>` um eine Seite mit `AppPage`). Rechte unverändert: Zugänge und Regeln mit `core.settings:edit`, API-Schlüssel mit `core.apikeys:*`. Jeder Zugang zeigt die Zeile **Stand** (offene Störung aus dem Arbeitsvorrat, `stand` in `GET /api/verbindungen`). Module melden eigene Abschnitte je Reiter an (`WebModule.schnittstellen`, Typ `SchnittstellenAbschnitt`; Verzeichnis `web/src/schnittstellen.ts`, Absprung `schnittstelleLink('<Reiter>')`): Im Reiter **SAP** stehen die Übernahme aus SAP von TC Oberthal und der Datenimport von Euroflex (bisher Reiter der Stammdaten-Apps).

Die App erscheint im Menü, sobald man einen Reiter sehen darf. Die App *TC Oberthal → Stammdaten* ist aufgelöst; ihre Rechte gelten für das Kapitel *Verein und Bank* und den Abschnitt *Übernahme aus SAP*. Ältere Abschnitte dieser Datei nennen noch „Schnittstellen → Anbindungen“ – gemeint ist der Reiter der jeweiligen Schnittstelle. **Nextcloud: ein Zugang (S2 – umgesetzt):** Adresse, Benutzer und App-Passwort der Nextcloud stehen nur noch in der Anbindung `nextcloud` (*Administration → Schnittstellen → Nextcloud*, `server/src/lib/nextcloud.ts`). Die tägliche Sicherung (`cfgLesen` in `server/src/backup-export.ts`) und die Dokumentenablage des Vereins lesen beide diesen Zugang; die Seite *Sicherung* zeigt ihn an und pflegt nur noch Ordner, Uhrzeit, Format und Aufbewahrung.

Migration `018_nextcloud_ein_zugang.sql` übernimmt den Zugang der Sicherung, sonst den der bisherigen Anbindung `tco.nextcloud`; die alten Angaben bleiben ungenutzt stehen. **Kontenfindung (E4):** *Einstellungen → TC Oberthal → Kontenfindung* zeigt für jeden Vorgang das bebuchte FI-Konto und führt zur Pflegestelle. **Meine Daten (N2):** eine App für Mitglieder (Kontakt, Bank, Verträge, Änderungen) und externe Hallennutzer (Kontaktdaten) – bisher zwei; *Platz buchen* mit Reitern statt Umschalter (B2). **Zugänge an einer Stelle (N3):** *Mitglieder → Zugänge* mit den Reitern Registrierungen (Mitglieder/Hallennutzer), Zuordnung und EP3-Abgleich (`modules/tco/web/platz/ZugaengeApp.tsx`); die Platzverwaltung behält Plätze, Belegung, Training und Abos.

**Einstellungen und Stammdaten (E5, N7):** Im Fachbaum gibt es keine Gruppe „Einstellungen“ mehr – *Kontenstamm* steht unter Finanzen, *Produkte und Preise* unter Tennishalle; Euroflex: *Kontakte* mit eigenem Recht, *Produkte und Wertelisten* statt „Stammdaten“. **Importe einheitlich (S4):** laufende Importe stehen als Knopf **Importieren** oben rechts in der Fach-App und zeigen denselben Ablauf (Quelle wählen → Prüfen → Übernehmen → Protokoll; `web/src/components/ImportDialog.tsx`) – Jugendtraining, Spielerdaten (nuLiga), EP3, Bankimport. **Alle Preise in einer App (N4):** *Einstellungen → Produkte und Preise* mit den Sichten *Alle Produkte*, *Hallenpreise (Wochenplan)*, *Getränke*, *Speisen und Gästepreise* (`/tco/produkte?sicht=…`); Das Verzehrbuch zeigt seine Preise nur noch an; die **Clubhausabrechnung** pflegt Getränke und Preise wieder direkt im Reiter *Getränke und Preise* (Getränk anlegen, neuer Preis ab Datum, Recht `tco.clubhaus:edit`) – dieselbe Liste wie die Sicht *Getränke*, mit Verweis dorthin.

**Keine doppelt gepflegten Angaben (E3):** IBAN und BIC des Vereins stehen nur noch unter *Verein und Bank*; der Beitragseinzug liest sie von dort (Altbestand mit abweichender IBAN: Aufgabe im Arbeitsvorrat, Entscheidung im Kapitel *Beitragseinzug*). **Aktive Version:** neben dem Logo steht „Stand TT.MM. HH:MM“ – die Uhrzeit des Commits, aus dem das laufende Image gebaut wurde (CI → Build-Argumente `BUILD_ZEIT`/`BUILD_SHA` → `/api/auth/me` → `web/src/version.ts`; Tooltip mit Datum und Kennung; zusätzlich im Benutzermenü und in `/api/health`). Baut der Server das Image selbst (`./update.sh`, `./install.sh`), setzen die Skripte beide Angaben aus dem Git-Stand (`version_setzen` in `scripts/env.sh` → `build.args` in `docker-compose.yml`); bei Start ohne Docker oder ohne Git-Arbeitskopie bleibt die Anzeige leer.

Daneben ein Knopf **Seite neu laden**; `index.html` wird ohne Zwischenspeicher ausgeliefert (`Cache-Control: no-cache`), Dateien unter `assets/` (mit Prüfsumme im Namen) lange gespeichert – nach einem Update genügt Neuladen. **Startseite:** Begrüßung „Hallo <Vorname>“ – der Vorname kommt aus dem zugeordneten Mitglied bzw. Hallenkunden (`ServerModule.vorname`), sonst aus dem Anzeigenamen. **Alle Logos an einer Stelle (E2):** *Einstellungen → Portal → Erscheinungsbild* – Logo der Oberfläche, Kopfband des Vereins, Ausdrucke von Euroflex; Module melden ihr Logo über `WebModule.logos` an. **Weitere Kapitel der Einstellungen (TC Oberthal):** *Beitragseinzug* (Gläubigerdaten, bisher aufklappbarer Bereich in den Sollstellungen) und *Instandhaltung* (E-Mail Vorstand, Löschfrist der Fotos; bisher im Reiter „Stammdaten“ der Schadensmeldungen), die Paperless-Angaben von Clubhaus und Instandhaltung im Reiter *Schnittstellen → Paperless*; *Hallenschlüssel* (bisher Zahnrad-Dialog), *Clubhaus* und *Verzehr* (bisher Reiter „Einstellungen“ in Clubhausabrechnung und Verzehrbuch) sind Kapitel unter *Administration → Einstellungen → TC Oberthal*; in den Fach-Apps springt das Zahnrad dorthin.

Rechte wie bisher (`tco.schluessel:admin`, `tco.clubhaus:edit`, `tco.verzehr:admin`). **E-Mail-Texte des Vereins vorbelegen:** *Einstellungen → TC Oberthal → E-Mail-Texte* zeigt je Anlass den Standardtext mit seinen Platzhaltern; geändert und gesichert gilt der Text des Vereins (Tabelle `tco.mailtexte`, Migration `071_mailtexte.sql`, Änderungsbeleg „E-Mail-Text des Vereins“), *Standardtext* nimmt ihn zurück. Automatische E-Mails zu Mitgliedsantrag, Registrierung und Schnuppertraining stehen mit ihrem Standardtext im Verzeichnis und werden über `mailtextFuellen()` gefüllt (bedingte Teile wie Begründung oder Mandat als Platzhalter). Ebenso Vertragsangebot, Hallenrechnung (`halle/mailtext.ts`; Einzel- und Sammelversand), Startkennwort und Verzehrbelege; für Hallenabo, Hallenschlüssel und Instandhaltung ist der **Rahmen** (Betreff, Anrede, Gruß) vorbelegbar, die Nachricht gibt der Vorgang vor.

Verzeichnis und Logik: `modules/tco/server/mailtexte.ts` (`MAILTEXTE`, `mailtext`, `mailtextVorlage`, `unterlagenMail`), Routen `GET/PUT/DELETE /api/m/tco/mailtexte` (Recht `tco.stammdaten:edit`), Oberfläche `modules/tco/web/einstellungen/Mailtexte.tsx`. Beim Sichern wird geprüft, dass nur bekannte Platzhalter vorkommen und Pflicht-Platzhalter (z. B. `{Link}`) enthalten sind. Umgesetzt für: Aufnahmebestätigung, Mitgliederinformation, Mitgliedschaftsbestätigung, Kündigungsbestätigung, SEPA-Mandat, Mitgliederunterlagen, Kündigung nicht freigegeben, Einladung zum Portal, Zugangslink (die beiden letzten als Vorbelegung im Dialog). Ein weiterer Anlass: im Verzeichnis eintragen und an der Sendestelle `mailtext()` verwenden.

**Vereinsformular in Teilen:** Der Datensatz `tco.verein` wird an der Stelle gepflegt, an die der jeweilige Teil gehört (`VereinFormular` in `modules/tco/web/Stammdaten.tsx`): *Einstellungen → TC Oberthal → Verein und Bank*, *→ Tennishalle* (Rechnungen verwalten), *→ Finanzen* (Konten der FI-Belege) und *Schnittstellen → Paperless → TC Oberthal → Finanzen: offene Belege* (Dokumenttypen, Speicherpfad, Custom Fields). **Eine App „Einstellungen“ (E1 – Stufe 1 und 2 umgesetzt):** *Administration → Einstellungen* zeigt links die Kapitel je Anwendung und rechts das gewählte Kapitel: Portal (Allgemein, Erscheinungsbild), TC Oberthal (Verein und Bank), Euroflex (Firma und Bank, E-Mail-Texte).

Module melden ihre Kapitel mit `WebModule.einstellungen` an (`{ id, text, icon, permission, component }`, Typ `EinstellungsKapitel` in `web/src/platform.ts`); Rahmen `web/src/pages/EinstellungenPage.tsx`, Verzeichnis `web/src/einstellungen.ts`. Das Kapitel steht in der Adresse (`?kapitel=<modul>.<id>`), Fach-Apps springen mit `einstellungLink('<modul>', '<id>')` hinein – `server/test/einstellungen_kapitel.test.ts` prüft, dass jeder Absprung ein angemeldetes Kapitel trifft. Die App erscheint im Menü, sobald man ein Kapitel sehen darf (kein eigenes Recht an der Route). Die bisherigen Reiter *Verein und Anbindungen* (TC Oberthal → Stammdaten) sowie *Firmendaten* und *E-Mail-Texte* (Euroflex → Stammdaten) sind entfallen; dort steht ein Absprung.

Noch an alter Stelle: Einstellungen von Clubhaus, Verzehr, Hallenschlüssel und Instandhaltung (Stufe 3). **Mein Bereich (N1 – umgesetzt):** Was jemand für sich selbst tut, steht im Menü, auf der Startseite und in der Rollenpflege in der Gruppe *Mein Bereich*: Meine Mitgliedschaft, Meine Daten, Platz buchen, Mein Verzehr, Meine Trainingszeiten, Schaden melden. Pfade und Rechte sind unverändert; die Fachgruppen (Mitglieder, Jugend, Tennishalle, Clubhaus, Instandhaltung) enthalten nur noch Verwaltung. Funktionsschalter: Diese Apps hängen jetzt am Bereich *Mein Bereich*, nicht mehr an ihrem früheren Bereich. **Paperless je Bereich (S5 – umgesetzt):** Jeder Bereich hat ein eigenes Paperless; zwei Bereiche zeigen nie auf dieselbe Adresse.

TC Oberthal behält den bisherigen Zugang (*Paperless-ngx TC Oberthal*, Id weiter `paperless`), Euroflex hat *Paperless-ngx Euroflex* (`transport.paperless`). **Übergang:** Solange dort nichts eingetragen ist, läuft die Ablage von Euroflex weiter über den bisherigen Zugang (`paperlessDef('transport', 'Euroflex', { uebergang: true })`) – sichtbar als Aufgabe „Euroflex nutzt noch das Paperless von TC Oberthal“ im Arbeitsvorrat der Administration und als Hinweis in den Stammdaten von Euroflex; mit dem Eintragen unter *Administration → Schnittstellen → Anbindungen* gilt nur noch das eigene Paperless. Technik: `paperlessDef(modul, name)`, `paperlessFuer(modul)`, `paperlessZugang(modul)`, `paperlessAlle()` und die Prüfung `paperlessEindeutig` in `server/src/lib/verbindungen.ts` (gleiche Adresse wird beim Sichern und beim Verbindungstest abgelehnt); ein neues Modul meldet sein Paperless mit `paperlessDef('<modul>', '<Name>')` in `ServerModule.verbindungen` an. Die Auswahllisten der Paperless-Zuordnung kommen je Anwendung aus deren Paperless; ausgehende E-Mails schreiben jeden Freigabelink mit dem Zugang um, zu dem seine Adresse gehört (`ausgehendMehrere`).

Installation ohne Verein: Migration `transport/008` zieht den bisherigen Zugang zu Euroflex um. **Arbeitsvorrat im Kern (V2 – umgesetzt):** Die Startseite zeigt über den Kacheln die offenen Vorgänge aller Anwendungen, je Anwendung ein Block (*Portal*, *TC Oberthal*). Jeder sieht die Einträge, deren App er bedienen darf – das Recht der Vereinsübersicht braucht es dafür nicht mehr. Abruf `GET /api/arbeitsvorrat` (`server/src/lib/arbeitsvorrat.ts`, `server/src/routes/arbeitsvorrat.ts`); Module melden ihre Quellen mit `ServerModule.arbeitsvorrat` an und prüfen die Rechte je Eintrag selbst, Zusätze am Eintrag (Knopf „Zahlungsdaten“) über `WebModule.arbeitsvorratZusatz`; Darstellung `web/src/components/Arbeitsvorrat.tsx`.

Der Hinweis zur fehlgeschlagenen Nextcloud-Sicherung kommt vom Kern (Gruppe *Portal*, Zuständigkeit *Administration*). Liefert eine Anwendung keine Einträge (Fehler), bleiben die anderen sichtbar und ein Eintrag nennt die Störung. Die Vereinsübersicht zeigt weiter den Ausschnitt TC Oberthal. **Hinweise im Arbeitsvorrat (V1 – Teil 1 umgesetzt):** Ereignisse, die jemand wissen muss, meldet die Stelle, an der sie geschehen (`hinweisMelden`/`stoerungMelden` in `server/src/lib/hinweise.ts`, im Verein `tcoHinweis`; Tabelle `core.hinweise`, Migration `017_hinweise.sql`). Der Hinweis steht unter der genannten Zuständigkeit, bis jemand mit dem Recht der zugehörigen App **gesehen** ankreuzt (`POST /api/arbeitsvorrat/hinweis-gesehen`, einzeln oder alle einer Art); Störungen schließen sich mit `hinweisBeheben` nach dem nächsten Erfolg von selbst.

Je Quelle und Objekt gibt es einen offenen Hinweis, Wiederholungen zählen hoch. Es melden sich: Kontaktdaten, Bankverbindung, Kündigung, Beitragswechsel/Jugendtraining und Gruppen aus *Meine Mitgliedschaft*, *Mein Konto* der Hallennutzer, eingelöste Einladung, Selbstfreischaltung externer Hallennutzer, Sperre nach Austritt. Welche Ereignisquelle wie abgedeckt ist, steht in `modules/tco/server/dashboard/ereignisquellen.ts` (`aufgabe`, `hinweis`, `offen`, `ohne`) und wird von `server/test/arbeitsvorrat_absicherung.test.ts` bewacht. **Teil 2 (umgesetzt):** Störungen der Schnittstellen stehen rot unter *Administration* und schließen sich nach dem nächsten erfolgreichen Aufruf von selbst – Paperless je Zugang (Meldestelle `paperlessMelder` in `server/src/lib/paperless.ts`, eingehängt in `app.ts`), EP3, Trainerstunden, Schulferien, Mailabruf und Nextcloud über `tcoSchnittstelle(<Anbindung>, …)` (`ueberwacht` im Kern).

Dazu: jede nicht gesendete E-Mail (`MAIL_FEHLER`), Rückläufer/Abwesenheit/Antworten (`MAIL_RUECKLAUF`) und der Dokumenteneingang (Einträge `EINGANG_FEHLER`, `EINGANG_PRUEFEN` unter *Dokumente*). Euroflex hat einen eigenen Block (`ServerModule.arbeitsvorrat`). Im Verzeichnis gibt es keinen offenen Punkt mehr (Abdeckung `aufgabe`, `hinweis`, `ueberwacht` oder `ohne` mit Begründung); der Test lässt keinen neuen zu. **Funktionsschalter (F1 – Rahmen umgesetzt):** *Administration → Einstellungen → Funktionen* (Recht `core.funktionen:edit`, Tabelle `core.funktionen`, Änderungsbeleg „Funktionsschalter“). Abschaltbar sind Anwendungen, Bereiche und alle Apps – von selbst aus dem Rechtekatalog, außer Benutzer, Rollen, Einstellungen, Funktionen und Sicherung – sowie einzelne Funktionen, die ein Modul anmeldet (`ServerModule.funktionen`, z. B. EP3-Import, Bankimport, manuelle Buchung und Umbuchung, Geldkonto tauschen, Storno, Perioden, Import Trainerstunden, SAP-Übernahme).

Abgeschaltet gilt für alle Benutzer, auch Administratoren: Die Rechte hat niemand mehr (`hasPermission` im Server, `useCan` in der Oberfläche; Rechte mit abgeschalteter Voraussetzung fallen mit weg), Menü, Startseite und Seiten verschwinden, angemeldete Routen antworten mit 403 (`code: FUNKTION_AUS`), Läufe abgeschalteter Apps ruhen; Daten und Rollenzuordnungen bleiben. Abfragen: `funktionAktiv(id)` / `appAktiv(modul, app)` (`server/src/funktionsschalter.ts`) und `useFunktion()` (`web/src/session.tsx`). Tests: `server/test/funktionen.test.ts`, `server/test/funktionen_verzeichnis.test.ts`. Öffentliche Formulare sind ebenfalls angemeldet (Online-Mitgliedsantrag, Schnuppertraining, Registrierung mit eigenem Schalter; Einladung und Schlüssel-Quittung nur zusammen mit ihrer App, `nurMitApp`): Der Server weist ab, die Seite zeigt den Hinweis aus `web/src/components/NichtVerfuegbar.tsx`, „Registrieren“ verschwindet von der Anmeldeseite.

Noch offen: weitere Funktionen innerhalb der Apps. **Aufräumen (K1–K5, A1, N5, N6, S3, B4 – umgesetzt):** Administration in fünf Gruppen (*Benutzer und Rechte*, *Einstellungen*, *Schnittstellen* mit Anbindungen, Paperless-Zuordnung und API-Schlüssel, *Protokolle*, *System*); Dokumenten-Upload unter *Dokumente*; App „Instandhaltung“ heißt „Schadensmeldungen“; Rollenpflege in der Reihenfolge des Menüs (lose Apps im Bereich „Allgemein“) – `server/test/menue_rollenpflege.test.ts` hält Menü und Rechtekatalog gleich und prüft, dass das Zahnrad nur für Einstellungen steht und jede App ihr eigenes Icon hat; das E-Mail-Protokoll gibt es nur noch einmal (Anbindungen zeigen Testmail und die letzten 5 Versuche, „Protokoll leeren“ steht in der App E-Mail-Protokoll, Recht `core.settings:edit`).

**Absicherung des Arbeitsvorrats (V3, umgesetzt):** `server/test/arbeitsvorrat_absicherung.test.ts` prüft in der CI, dass jeder Verweis eines Eintrags auf eine vorhandene Seite und einen vorhandenen Reiter führt und dass jede Anbindung, jeder automatische Lauf, jeder Eingang ohne Anmeldung, jede Meldung und jede ändernde Route der Selbstbedienung in `modules/tco/server/dashboard/ereignisquellen.ts` entschieden ist (Eintrag im Arbeitsvorrat, offener Punkt oder begründet ohne) – neue Quellen ohne Entscheidung lassen die CI scheitern, die Zahl der offenen Punkte darf nur sinken. **Sicherungspunkt vor dem Umbau:** Branch `sicherung/2026-11-14`, Sichern der Daten und Zurücksetzen in [docs/sicherungspunkt-2026-11-14.md](../sicherungspunkt-2026-11-14.md).