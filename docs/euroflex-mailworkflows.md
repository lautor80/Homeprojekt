# Euroflex – Mail-Workflows Eingang und Ausgang

Zwei Workflows über Outlook 365 und n8n für die Euroflex-Auftragsverwaltung (`modules/transport`):

- **Eingang:** E-Mails aus einem Outlook-365-Postfach werden samt Anhängen ins Portal geholt, lokal per OCR gelesen, dem
  richtigen Auftrag zugeordnet und dort abgelegt – zuerst lokal (Ablageordner des PCs), später in Paperless.
- **Ausgang:** „Versenden…“ neben „Drucken“ erzeugt eine oder mehrere E-Mails mit den ausgewählten Dokumenten als Anhang.
  Standard ist der Entwurf in Outlook; mit dem Schalter „Automatisch senden“ gehen sie direkt raus.

Beide Workflows nutzen die vorhandene Microsoft-365-Anmeldung in n8n (siehe [n8n/EUROFLEX-MAILVERSAND.md](n8n/EUROFLEX-MAILVERSAND.md)).
Für den Eingang braucht die App in Entra zusätzlich **Mail.ReadWrite** für das Eingangspostfach (Lesen und Verschieben) –
siehe [n8n/EUROFLEX-MAILEINGANG.md](n8n/EUROFLEX-MAILEINGANG.md).

## Berechtigungen und Funktionsschalter

| Funktion (Administration → Funktionen) | Recht | Wirkung, wenn aus |
|---|---|---|
| `transport.versand.sammel` – Versenden über Outlook 365 | `transport.versand:execute` | Knopf „Versenden…“ fehlt, Routen `/versand/*` antworten 403 |
| `transport.versand.automatisch` – Automatisch senden | `transport.versandsenden:execute` | jede Mail wird Entwurf, auch wenn die Einstellung „Senden“ sagt |
| `transport.versand.rechnung` – Versand: Absender-Postfach je Dokumentart und BCC | – (Einstellungen: `transport.stammdaten:edit`, Versand: `transport.versand:execute`) | alle E-Mails gehen aus dem Postfach des Benutzers und ohne BCC |
| `transport.erinnerung` – Erinnerung an Frachtführer | `transport.versand:execute` | Job ruht, Filter „Rückmeldung“ und Abschnitt im Auftrag fehlen, siehe [Erinnerung an Frachtführer](transport/erinnerung-an-frachtfuehrer.md) |
| `transport.erinnerung.antwort` – Antwortseite und Antwortformular | keins (öffentlich über den Link der E-Mail) | E-Mail bittet nur um „eine kurze Antwort“, `/rueckmeldung` zeigt „nicht verfügbar“, Antworten im Posteingang werden nicht ausgewertet |
| `transport.eingang` – Posteingang | `transport.eingang:display`, `transport.eingang:edit` | App Posteingang fehlt |
| `transport.eingang.n8n` – E-Mail-Eingang über n8n | `transport.eingang:execute` (API-Schlüssel) | Lieferungen von n8n werden abgewiesen, Mails bleiben im Postfach |
| `transport.dialoge.schliessen` – Versand- und Druckdialoge sofort schließen | `transport.dialoge:execute` | Dialoge bleiben nach dem Auslösen offen und zeigen Ergebnis/Fehler (siehe „Dialoge schließen sofort“) |

Migration `011_mailworkflows.sql` gibt `transport.eingang:display/edit` allen Rollen, die `transport.versand:execute` haben.
`transport.versandsenden:execute` wird bewusst niemandem automatisch gegeben.

## Einstellungen

*Administration → Einstellungen → Euroflex → Mail-Workflows* (Recht `transport.stammdaten:edit`), Tabelle
`transport.workflow_einstellungen`, Typen und Standardwerte in `modules/transport/server/mailworkflows.ts`.

| Bereich | Feld | Standard | Bedeutung |
|---|---|---|---|
| Eingang | `ablageziel` | `lokal` | `lokal` = im Portal bis zur Übernahme in den Ablageordner, `paperless` = Kontext `auftrag.dokument` |
| Eingang | `schwelle` | 80 | ab diesem Trefferwert gilt der Vorschlag als sicher (grün); abgelegt wird nie automatisch – jede Ablage wird bestätigt |
| Eingang | `ordnerZugeordnet` / `ordnerPruefen` | `Portal/Zugeordnet` / `Portal/Prüfen` | nicht mehr verwendet – E-Mails bleiben in ihrem Outlook-Ordner und werden nur als gelesen markiert |
| Eingang | `mailAlsPdf` | ja | die E-Mail selbst zusätzlich als PDF ablegen |
| Eingang | `ocr` | ja | Texterkennung lokal (pdftotext, Tesseract deu+eng) |
| Eingang | `speicherWarnungMb` | 1024 | Warnung, wenn noch nicht übernommene Dateien mehr belegen |
| Eingang | `aufbewahrenDauerhaft` | `true` | Inhalte zugeordneter Dateien (übernommen, Paperless, Dublette) dauerhaft behalten – jederzeit herunterladbar |
| Eingang | `aufbewahrenTage` | 90 | nur ohne `aufbewahrenDauerhaft`: Inhalte zugeordneter Dateien so viele Tage behalten; 0 = sofort löschen |
| Eingang | `paperlessLoeschen` | `false` | In Paperless abgelegte Dateien (auch Dubletten eines Paperless-Dokuments) im Portal löschen, sobald Paperless das Dokument bestätigt – unabhängig von den beiden Zeilen darüber; Vorschau und Herunterladen holen das Original dann aus Paperless |
| Eingang | `rechnungAufteilen` | ja | PDF mit Rechnung, Ablieferbelegen und eigenem Transportauftrag aufteilen – siehe „Eingangsrechnungen“ |
| Eingang | `firmierungPruefen` | ja | Rechnungsempfänger gegen die Firmendaten und die früheren Firmierungen prüfen |
| Eingang | `firmierungAktion` | `markieren` | Rechnung an frühere Firmierung: `markieren` = nur Hinweis, `entwurf` = zusätzlich sofort die Reklamation als Entwurf |
| Eingang | `fruehereFirmierungen` | leer (Migration 024 belegt „Benjamin Hartyniuk Euroflex“, DE814480003 vor) | `[{ name, ustid }]` – daran wird eine falsch adressierte Rechnung sicher erkannt |
| Eingang | `postfaecher` | leer | Eingangspostfächer `[{ adresse, bezeichnung }]`, z. B. `info@…` „Info“ und `buchhaltung@…` „Buchhaltung“ – siehe „Mehrere Eingangspostfächer“ |
| Versand | `T`/`L`/`R`.`vorauswahl` | T, L ja; R nein | im Dialog vorausgewählt |
| Versand | `T`/`L`/`R`.`modus` | `entwurf` | `senden` wirkt nur mit Funktion „Automatisch senden“ und Recht |
| Versand | `T`/`L`/`R`.`absender` | leer | festes Absender-Postfach dieser Dokumentart (leer = Postfach des Benutzers) |
| Versand | `T`/`L`/`R`.`bcc` | leer | feste BCC-Adresse(n); die Oberfläche bietet sie nur für die **Rechnung** an (z. B. DATEV-Upload) |

In der Oberfläche steht alles zum Versand in **einem** Abschnitt *Versand*: je Dokumentart Vorauswahl, Modus, Absender-Postfach
und (nur Rechnung) BCC. Der frühere Abschnitt *Rechnungsversand* ist darin aufgegangen.

API: `GET /api/m/transport/workflow-einstellungen` → `{ eingang, versand, rechnung, erinnerung, erinnerungPlan }`; `PUT { eingang, versand, erinnerung?, erinnerungUhrzeit? }`. `rechnung`
(= Absender/BCC von R, Spalte `rechnung`) wird beim Sichern mitgeschrieben und nur noch für ältere Stände gelesen: Fehlt
`versand.R.absender`, gelten die Werte aus `rechnung`.

## Eingang

### Ablauf

```
Outlook 365 (Eingangspostfach, Ordner aus der n8n-Konfiguration, Standard: Posteingang)
  └─ n8n „Euroflex Maileingang“: Zeitplan 5 min · Webhook „jetzt abrufen“
       Graph: ungelesene Mails + Anhänge  →  POST /api/m/transport/eingang/mail  (Bearer pk_transport_…)
       Antwort { aktion: { ordner: null, gelesen: true } }  →  Mail bleibt in ihrem Ordner, wird nur als gelesen markiert
Portal
  1. Idempotenz Postfach + Message-ID; Signatur-Logos, .ics, .vcf, .p7s herausfiltern
  2. OCR lokal (Einstellung ocr): PDF → pdftotext; gescanntes PDF ohne Text → pdftoppm (3 Seiten, 200 dpi) + Tesseract; Bild → Tesseract
  3. Zuordnung (eingang/logik.ts, reine Funktionen) – je Auftrag Summe der Punkte, höchstens 100
  4. Immer Prüfliste: eindeutig und ≥ Schwelle als sicherer Vorschlag, sonst Vorschlag mit Hinweis – abgelegt wird erst mit „Ablage bestätigen“
  5. Ablage am Auftrag (Ablageziel), Mail als PDF zusätzlich
```

### Zuordnung (Punkte)

| Merkmal | Punkte |
|---|---|
| Antwort auf eine eigene Mail: `in_reply_to`/`references` ↔ `core.mail_protokoll.message_id` mit `anwendung` Euroflex, `objekt` = Auftragsnr. (bei `nr-1` Fahrtzusatz abschneiden) | 100 |
| Auftrags- oder Rechnungsnummer `JJJJ_NNNN` (auch `JJJJ-NNNN`, `JJJJ/NNNN`, `JJJJNNNN` nur mit Wortgrenze, `JJJJNNNN` nicht, wenn es ein Datum sein kann) in Betreff, Mailtext oder Dateiname; im OCR-Text (Texterkennung) **nur** `JJJJ_NNNN` mit Unterstrich – `JJJJ NNNN` mit Leerzeichen und alle anderen Schreibweisen werden dort nicht angeboten – es zählt, wenn es den Auftrag (`auftragsnr`) bzw. die Rechnung (`faktura`) gibt | 90 |
| Ordernummer, Ladenummer (Auftrag oder Stops) oder Rechnungsnummer (`faktura`) in anderem Format – mindestens 4 Zeichen **mit mindestens einer Ziffer** (Platzhalter wie „FOLGT“ oder „Muster“ zählen nicht), mit Wortgrenze | 70 |
| Absender = E-Mail von Kunde, Unternehmer oder Rechnungsempfänger eines **offenen** Auftrags (nicht abgeschlossen, ohne Rechnung bzw. letzte 90 Tage) | 50, wenn genau ein Auftrag; sonst 30 je Kandidat |

**Nummernsuche zuerst:** Die Auftrags-/Rechnungsnummer wird vor allem anderen gesucht. Gibt es einen solchen Treffer (oder ist die
Mail eine Antwort auf eine eigene Mail), bleiben nur diese Aufträge Kandidaten – Referenz- und Absendertreffer anderer Aufträge
fallen weg (für denselben Auftrag zählen sie weiter als Zusatz). Die Begründung nennt die **Herkunft** jeder Fundstelle mit
Textausschnitt, z. B. „Auftragsnummer 2026_1264 – Herkunft: PDF „Rechnung.PDF“ (Texterkennung): „…Ihre Referenz 2026 1264 vom…“;
Dateiname „Rechnung_2026_1264.pdf““. Die kompakte Schreibweise `JJJJNNNN` zählt nur, wenn sie kein Datum `JJJJMMTT` sein kann
(Dateinamen wie `503_20261117_….PDF` enthalten fast immer das Belegdatum).

Die Punkte eines Auftrags werden addiert und auf 100 gedeckelt. Die Begründungen (`[{grund, punkte}]`) stehen am Vorgang
und werden in der Prüfliste angezeigt. Liegen zwei Aufträge gleichauf, ist die Zuordnung nicht eindeutig → Prüfliste.

### Schnittstelle für n8n (API-Schlüssel, Recht `transport.eingang:execute`)

`POST /api/m/transport/eingang/mail` (bodyLimit 80 MB, höchstens 40 Anhänge)

```json
{
  "postfach": "auftraege@firma.de",
  "graph_id": "AAMk…",
  "message_id": "<abc@mail.example>",
  "in_reply_to": "<…>", "references": "<…> <…>",
  "von": "Einkauf <einkauf@kunde.de>", "an": "auftraege@firma.de", "betreff": "AW: Lieferschein 2026_0153",
  "datum": "2026-11-17T06:12:00Z",
  "text": "…", "html": "<p>…</p>",
  "anhaenge": [{ "name": "Scan.pdf", "mime": "application/pdf", "inhalt": "<base64>" }]
}
```

Antwort: `{ "vorgang": 12, "status": "abgelegt" | "pruefen" | "ignoriert" | "doppelt", "auftragsnr": "2026_0153" | null,
"aktion": { "ordner": null, "gelesen": true } }`. Die E-Mail wird in Outlook **nicht mehr verschoben**: n8n markiert sie nur als
gelesen und ruft nur ungelesene ab. Bei `doppelt` (schon verarbeitet) ebenfalls mit `aktion`. Die Einstellungen
`ordnerZugeordnet`/`ordnerPruefen` werden nicht mehr verwendet; nennt eine Antwort doch einen Ordner, verschiebt der Workflow wie früher.

### Prüfliste und Ablage (Oberfläche)

| Methode | Pfad | Recht | Inhalt |
|---|---|---|---|
| GET | `/eingang/vorgaenge?status=pruefen\|fehler\|abgelegt\|ignoriert` | display | Liste: id, von, von_name, betreff, datum, status, auftragsnr, punkte, anzahl_dokumente |
| GET | `/eingang/vorschlaege` | display + auftraege:display | Sichere Vorschläge für die Auftragsliste: offene E-Mails mit eindeutigem Auftrag ab Schwelle (id, auftragsnr, punkte, von, betreff, datum, vorgemerkt, anzahl_dokumente offen, firmierung) + schwelle, ablageziel |
| GET | `/eingang/vorgaenge/:id` | display | Vorgang mit text, begruendung, kandidaten (mit Kunde/Datum), dokumente (id, art, datei, mime, groesse, status, ziel, ocr_auszug) |
| GET | `/eingang/dokumente/:id/datei` | edit | Dateiinhalt (solange vorhanden), CSP-Sandbox |
| POST | `/eingang/vorgaenge/:id/ablegen` | edit + auftraege:display | `{ auftragsnr, dokumente: number[] }` – legt am Auftrag ab (Ablageziel) |
| POST | `/eingang/vorgaenge/:id/vormerken` | edit + auftraege:display | `{ auftragsnr, dokumente?: number[] }` – E-Mail bearbeiten, ohne abzulegen (Reiter „Posteingang“); `DELETE` hebt die Vormerkung auf |
| POST | `/eingang/uebergabe` | edit + auftraege:display | `{ vorgaenge?: number[] }` – gesammelte Übergabe aller (oder der genannten) vorgemerkten E-Mails am vorgemerkten Auftrag (Ablageziel); Antwort `emails, abgelegt, wartet, dubletten, fehler, ergebnisse[], text` |
| POST | `/eingang/vorgaenge/:id/ignorieren` | edit | Vorgang und Dokumente ignorieren, Inhalte löschen |
| POST | `/eingang/vorgaenge/:id/neu-bewerten` | edit | Zuordnung neu berechnen |
| POST | `/eingang/abruf` | edit | offene Vorgänge neu bewerten, n8n-Webhook „jetzt abrufen“ anstoßen (falls eingerichtet) |
| GET | `/eingang/dokumente/:id/seiten` | edit | Einordnung je Seite `[{ art: R\|A\|T, sicher, grund }]` als Vorschlag für „Aufteilen…“ |
| POST | `/eingang/dokumente/:id/aufteilen` | edit | `{ arten: ("R"\|"A"\|"T")[] }` – PDF nach dieser Einordnung aufteilen; `DELETE` nimmt die Aufteilung zurück |
| POST | `/eingang/vorgaenge/:id/reklamation` | edit | Bitte um Rechnungskorrektur als Entwurf im Postfach ablegen |
| GET | `/eingang/speicher` | display | `{ bytes, dateien, warnungMb, warnung: boolean }` – Belegung durch noch nicht übernommene Inhalte; dazu `aufbewahrt*` (zugeordnet und aufbewahrt) und `paperlessBytes/paperlessDateien/paperlessLoeschen` (davon auch in Paperless) |
| POST | `/eingang/speicher/aufraeumen` | edit | Aufbewahrung sofort anwenden: `{ geloescht, originale, offen, text, speicher }` – mit `paperlessLoeschen` wird der Bestand geprüft und gelöscht, was Paperless bestätigt, danach die Originale aufgeteilter PDFs ohne Teil im Portal (`originale`); `offen` = von Paperless nicht bestätigt, bleibt im Portal. Die Einstellungsseite ruft das nach dem Sichern auf |
| GET | `/auftraege/:nr/eingang` | auftraege:display | Eingangsdokumente am Auftrag: id, datei, mime, groesse, status, ziel, von, betreff, datum |
| POST | `/eingang/dokumente/:id/uebernommen` | auftraege:edit | Browser hat die Datei in den Ablageordner (Unterordner `Eingang/`) geschrieben → Status `uebernommen`, Inhalt je nach Aufbewahrung |

**Reiter der App Posteingang:** *Posteingang* (zuerst) und *Prüfliste* – gleiches Layout (Liste links, E-Mail rechts mit Vorschlag,
Begründung und Kandidaten). Im Reiter *Posteingang* wird je E-Mail nur **vorgemerkt** (Auftrag und Dateien, Migration 022:
`vorgemerkt_am/_von/_dokumente`); die Liste kennzeichnet „Vorgemerkt · Auftrag“. **Gesammelt übergeben** legt alle vorgemerkten
E-Mails ab – jede für sich, Fehler halten die übrigen nicht auf. „Posteingang abrufen“ bewertet vorgemerkte E-Mails nicht neu;
„Neu bewerten“ an der E-Mail hebt die Vormerkung auf. Die *Prüfliste* arbeitet wie bisher (einzeln „Ablage bestätigen“).

**Verarbeitete E-Mails verschwinden sofort** (`web/eingang/listenstand.ts`): Nach jeder Aktion an einer E-Mail nimmt die Liste sie
anhand des Status aus der Antwort des Servers gleich heraus, wenn er nicht mehr zur gewählten Ansicht passt (z. B. *Zu prüfen* →
abgelegt oder ignoriert), wählt die nächste E-Mail und lädt die Liste direkt danach neu. Vormerken und Teilablage (Status bleibt
„prüfen“) lassen die E-Mail stehen. Antworten älterer Ladevorgänge werden verworfen, damit sie eine verarbeitete E-Mail nicht
zurückbringen. Kehrt man in das Fenster zurück (z. B. nach „Auftrag daraus anlegen“ in einem anderen Tab), lädt die Liste ebenfalls neu.

### Lokale Ablage und Speicher

- Ablageziel `lokal`: Dokumente erhalten Status `wartet`, Inhalt bleibt in `transport.eing_dokumente.inhalt`.
  Öffnet jemand den Auftrag mit verbundenem Ablageordner, schreibt der Browser die wartenden Dateien nach `Eingang/` und meldet
  jede mit `POST /eingang/dokumente/:id/uebernommen` (mit `ablage_name`). Der Inhalt bleibt danach im Portal – standardmäßig
  dauerhaft (`aufbewahrenDauerhaft`), sonst `aufbewahrenTage` –, damit die Datei im Posteingang und am Auftrag herunterladbar bleibt und **Erneut ablegen** (Posteingang je E-Mail, Auftragsliste „Neu ablegen“) die Datei wieder in `Eingang/` schreiben
  kann (gleicher Name, wird ersetzt; Ordner wird angelegt); danach löscht `aufbewahrungAufraeumen` ihn (läuft bei jedem Eingang und
  jeder Übernahme; bei dauerhafter Aufbewahrung nie). Mit 0 Tagen wird wie früher sofort gelöscht.
- Fehlt ein Inhalt (vor der dauerhaften Aufbewahrung gelöscht), füllt eine erneute Lieferung derselben E-Mail ihn wieder auf
  (`inhalteNachladen`: Anhänge über Prüfsumme bzw. Dateiname, E-Mail als PDF neu erzeugt) – dazu die Mail in Outlook zurück in den
  Quellordner verschieben und als ungelesen markieren.
- Ablageziel `paperless`: Ablage über Kontext `auftrag.dokument`, Verknüpfung in `transport.auftrag_dokumente`; der Inhalt bleibt wie oben aufbewahrt (dauerhaft herunterladbar).
- **In Paperless abgelegte Dateien im Portal löschen** (`paperlessLoeschen`, Standard aus): Liegt eine Datei in Paperless
  (Status `abgelegt` oder `dublette`, Ziel `paperless`, `paperless_id` gesetzt), braucht das Portal keine zweite Kopie.
  - Neue Ablage: Hat Paperless das Dokument angenommen (Dokumentnummer liegt vor), wird der Inhalt im Portal sofort gelöscht.
  - Bestand: `paperlessAufraeumen` fragt je Dokument bei Paperless nach (`GET /api/documents/<id>/`) und löscht nur, was dort
    bestätigt ist. Im Papierkorb, gelöscht oder Paperless nicht erreichbar → der Inhalt **bleibt** im Portal. Der Lauf hängt wie
    die übrige Aufbewahrung an jedem Eingang und jeder Ablage (nach einem Durchgang mit unbestätigten Dokumenten 15 Minuten
    Pause) und sofort an `POST /eingang/speicher/aufraeumen` (nach dem Sichern der Einstellungen).
  - Abruf: `GET /eingang/dokumente/:id/datei` liefert ohne Inhalt im Portal das **Original aus Paperless** (`dokumentInhalt`,
    `inhalt.ts`) – Vorschau, Herunterladen und der Anhang der Reklamation funktionieren unverändert. Eine erneute Lieferung der
    E-Mail füllt solche Inhalte nicht wieder auf.
  - **Originale aufgeteilter PDFs** gehen mit: Liegt keiner der Teile mehr im Portal (alle in Paperless abgelegt und bestätigt
    bzw. ignoriert), wird auch das Original gelöscht (`originaleAufraeumen`). Solange ein Teil noch im Portal liegt – offen oder
    von Paperless nicht bestätigt –, bleibt es.
  - Nicht betroffen ist, was nicht in Paperless liegt: Dateien, die mit Ablageziel `lokal` in den Ablageordner des PCs
    geschrieben wurden bzw. darauf warten (`uebernommen`, `wartet`), und Dubletten im Portal – für sie gilt weiter
    `aufbewahrenDauerhaft`/`aufbewahrenTage`.
  - **Auftrag ändern:** Eine Dublette eines Paperless-Dokuments ohne Inhalt im Portal wird nicht erneut abgelegt, sondern das
    vorhandene Paperless-Dokument zusätzlich mit dem neuen Auftrag verknüpft.
- Nicht übernommene Inhalte werden **nie** automatisch gelöscht. Die Belegung zeigt die Einstellungsseite; ab
  `speicherWarnungMb` erscheint eine Warnung (auch im Arbeitsvorrat).
- Übernahme im Browser: automatisch beim Öffnen des Auftrags, wenn der Ablageordner verbunden und der Zugriff schon erteilt ist
  (sonst Link „Zugriff erlauben und übernehmen“, weil der Browser nur nach einem Klick fragen darf). Nötig sind
  `transport.eingang:edit` und `transport.auftraege:edit`. Gleiche Dateinamen werden nicht überschrieben („Name (2).pdf“).
- Dubletten (gleicher sha256 am selben Auftrag) werden nicht erneut abgelegt (Status `dublette`).
- Größenordnung: typische Mail 0,2–2 MB; bei ~20 Mails/Tag ohne Übernahme ~20 MB/Tag. Mit Übernahme liegen nur offene Dateien im Portal.

## Ausgang (Sammelversand)

### Bedienung

*Euroflex → Aufträge* (Liste, eine oder mehrere Zeilen markiert) bzw. Auftragsdetail → **„Versenden…“** neben „Drucken“:

1. Dokumentarten wählen: Transportauftrag (je Fahrt, an den Unternehmer der Fahrt), Lieferschein (an den Kunden), Rechnung mit
   ZUGFeRD (an den Rechnungsempfänger, sonst Kunde; nur bei Aufträgen mit Rechnung), optional XRechnung-XML.
   Vorauswahl aus den Einstellungen; haben alle gewählten Aufträge eine Rechnung, ist der **Transportauftrag nicht vorausgewählt**; sonst (Versand eines Auftrags) ist die **Rechnung nie vorausgewählt**.
2. Weitere Auftragsdateien (nur bei einem Auftrag): Paperless-Dokumente des Auftrags und Dateien aus dem Ablageordner.
3. Vorschau: **eine E-Mail je Auftrag und Empfänger**. Mehrere Dokumentarten an denselben Empfänger desselben Auftrags werden zu
   einer E-Mail zusammengefasst (Betreff und Text der ersten Art, Anhänge aller Arten). Empfänger, CC, Betreff, Text je Mail änderbar;
   Zeilen ohne Empfänger-Adresse sind markiert und werden übersprungen.
4. „N Entwürfe erzeugen“ bzw. „N E-Mails senden“. Ergebnis je Mail: Entwurf / gesendet / Fehler; Fehlgeschlagene lassen sich erneut senden.

Ohne eingerichtete Anbindung (oder als Rückfallweg) lädt „Als EML herunterladen“ je Mail eine EML-Datei herunter.

### Absender je Dokumentart und BCC (Rechnung)

Mit der Funktion `transport.versand.rechnung` und eingetragenen Adressen (*Einstellungen → Euroflex → Mail-Workflows → Versand*,
`versand.T/L/R.absender`, `versand.R.bcc`) gilt:

- Jede E-Mail geht aus dem **Absender-Postfach ihrer Dokumentart** hinaus (z. B. Transportauftrag aus `dispo@…`, Rechnung aus
  `buchhaltung@…`); leer = Postfach des Benutzers. Arten mit verschiedenem Absender oder BCC gehen bei „Versenden…“ **nie in einer
  E-Mail zusammen** (`mailsPlanen`, Option `gruppe`). Haben alle gewählten Arten einen festen Absender, braucht der Benutzer kein
  eigenes Postfach.
- Einzeldialog „E-Mail mit Anhängen…“: Absender/BCC der gewählten Vorlage (T, L, R); *Freier Text* aus dem Postfach des Benutzers.
- Jedes Absender-Postfach muss für die n8n-App freigegeben sein ([n8n/EUROFLEX-MAILVERSAND.md](n8n/EUROFLEX-MAILVERSAND.md), 1.2).
- `GET /mail/info` und `GET /versand/einstellungen` liefern `absender: { T, L, R: { absender, bcc[] } }` (und `rechnung` = R).

Für jede E-Mail mit einer Rechnung gilt zusätzlich:

- **Absender** ist das feste Postfach (z. B. `buchhaltung@…`) statt des Postfachs des Benutzers – der Entwurf liegt dann in dessen
  Ordner *Entwürfe*. Das Postfach muss für die n8n-App freigegeben sein ([n8n/EUROFLEX-MAILVERSAND.md](n8n/EUROFLEX-MAILVERSAND.md), 1.2).
- **BCC** an die feste(n) Adresse(n) (z. B. die DATEV-Upload-Adresse). Nur an der E-Mail an den Empfänger, nicht an der Kopie an die
  feste zweite Adresse; im E-Mail-Protokoll steht die BCC-Adresse bei den Empfängern.
- „Versenden…“: Die Rechnung ist immer eine **eigene E-Mail** (nie zusammen mit Lieferschein oder Transportauftrag), zusätzliche
  Dateien aus Ablageordner/Paperless werden nicht angehängt – die DATEV-Upload-Adresse übernimmt jeden Anhang als Beleg.
- Einzeldialog „E-Mail mit Anhängen…“: gilt bei der Vorlage *Rechnung*; der Dialog zeigt Absender und BCC an.
- E-Mail-Dateien (.eml) erhalten `From:` und `Bcc:`. Outlook übernimmt den Absender nur, wenn das Postfach im Outlook des Benutzers
  eingebunden ist.
- Die Adressen stehen **nur in der Datenbank**, nie im (öffentlichen) Repository: Die DATEV-Upload-Adresse ist ein Zugang zum
  Belegeingang.
- Hinweis XRechnung: Wird im Dialog „XRechnung zusätzlich“ gewählt, geht die XML-Datei ebenfalls an die BCC-Adresse. Die
  ZUGFeRD-PDF enthält die Rechnungsdaten bereits – für DATEV genügt sie.

### Eingangsrechnung an DATEV

Stand 25.12.2026. Unter „Weitere Auftragsdateien“ hat jede gewählte Datei ein Ziel: *An die Empfänger* (wie bisher) oder *An DATEV*.
Vom Posteingang erkannte Rechnungen (`eing_dokumente.rolle = 'rechnung'`, in `GET /auftraege/:nr/dokumente` als `eingangsrechnung`)
stehen auf *An DATEV*, alles andere auf *An die Empfänger*.

- Eigene E-Mail (Schlüssel `<Auftrag>||datev`, Rolle `datev`) nur mit diesen Dateien, auch ohne gewählte Dokumentart; nur bei einem Auftrag.
- Adresse, Modus und Absender: *Einstellungen → Euroflex → Mail-Workflows → Versand → Eingangsrechnungen an DATEV*, gespeichert in
  `workflow_einstellungen.versand.datev`. Die Adresse setzt immer der Server; An und CC aus der Anfrage werden ignoriert.
- Absender leer = Absender-Postfach der Rechnungen, sonst Postfach des Benutzers. Keine Kopie an die feste zweite Adresse.
- Gibt es im E-Mail-Protokoll schon eine E-Mail zu diesem Auftrag an die Adresse, nennt die Vorschau das (Hinweis, keine Sperre).
- `POST /versand/vorschau` nimmt `datev: string[]` (Dateinamen), `ausfuehren` und `eml` `datev: { zusatz, paperless }`.

### Modus

Je Mail gilt der Modus der (ersten) Dokumentart aus den Einstellungen. `senden` nur, wenn Funktion
`transport.versand.automatisch` an **und** Recht `transport.versandsenden:execute` vorhanden – sonst `entwurf`. Der Server prüft das,
die Oberfläche zeigt es nur an.

### Schnittstelle (Oberfläche → Portal)

| Methode | Pfad | Recht | Inhalt |
|---|---|---|---|
| GET | `/versand/einstellungen` | versand:execute | `{ vorauswahl, modus, senden_erlaubt, eingerichtet, postfach, kopie_an, max_mb }` – Vorauswahl für den Dialog (ohne Recht auf die Einstellungsseite) |
| POST | `/versand/vorschau` | versand:execute | `{ auftraege: string[], arten: ('T'\|'L'\|'R')[], xrechnung?: boolean }` → `{ mails: [{ schluessel, auftragsnr, fahrt?, rolle: 'unternehmer'\|'kunde'\|'rechnungsempfaenger', empfaenger_name, an, cc, betreff, text, arten, anhaenge: [{ name, groesse }], modus, hinweis?, fehler? }], senden_erlaubt: boolean }` |
| POST | `/versand/ausfuehren` | versand:execute | `{ auftraege, arten, xrechnung?, mails: [{ schluessel, an, cc, betreff, text }], zusatz?: [{ name, mime, inhalt_base64 }], paperless?: number[], nur_entwurf?: boolean }` → `{ ergebnisse: [{ schluessel, status: 'entwurf'\|'gesendet'\|'fehler', text }] }` |
| POST | `/versand/eml` | versand:execute | wie ausführen, liefert `{ dateien: [{ schluessel, name, inhalt_base64 }] }` (EML mit `X-Unsent: 1`) |

Regeln im Detail:
- Der Server rechnet die Vorschau bei „ausführen“ aus `auftraege`/`arten` neu; aus `mails` übernimmt er nur An, CC, Betreff und Text.
- „Gleicher Empfänger“ = gleiche E-Mail-Adresse (ohne Groß-/Kleinschreibung), ohne Adresse gleiche Adressnummer. Zwei Fahrten mit demselben Unternehmer ergeben eine Mail mit beiden Transportaufträgen.
- Eine Rechnungsnummer (auch Sammelrechnung) geht nur einmal hinaus – mit dem ersten ausgewählten Auftrag.
- `nur_entwurf: true` legt alle Mails als Entwurf ab, auch wenn „Senden“ erlaubt wäre.
- Status je Mail richtet sich nach der Mail an den Empfänger; scheitert nur die Kopie an die feste zweite Adresse, nennt der Text den Fehler – erneutes Senden schickt dem Kunden nichts doppelt.
- Zusätzliche Dateien (Ablageordner, Paperless) hängen an jeder Mail; Paperless nur bei genau einem Auftrag. Hat die Mail eine feste
  **BCC** (z. B. DATEV-Upload, die jeden Anhang als Beleg übernimmt), geht sie mit den zusätzlichen Dateien **ohne BCC** an den
  Empfänger, und die BCC-Adresse bekommt eine **eigene Mail nur mit den Belegen** (gleicher Betreff, Text, Absender; ohne Kopie an die
  feste zweite Adresse). Beim EML-Download sind das zwei Dateien (zweite mit „(Belege)“ im Namen). `zusatzVerteilen` in
  `sammelversand-logik.ts`.
- In der Auftragsliste ersetzt bei eingeschalteter Funktion ein Menü „E-Rechnung / Paperless“ das alte Menü „Versenden“; ist die Funktion aus, bleibt das alte EML-Menü.

Der Server erzeugt die PDFs selbst (wie `GET /pdf/:art/:id`) und ruft je Mail `euroflexMailSenden` aus `mailversand.ts` auf –
damit gelten Postfach je Benutzer, feste Kopieadresse und E-Mail-Protokoll wie beim Einzelversand. Die Message-IDs im
Protokoll lassen Antworten im Eingang sicher dem Auftrag zuordnen.

## Dialoge schließen sofort

Stand 17.11.2026. Jeder Knopf, der versendet, einen E-Mail-Entwurf erzeugt oder Dokumente herunterlädt, schließt seinen Dialog **sofort**; die Arbeit läuft im Hintergrund weiter, Ergebnis und Fehler erscheinen als Meldung unten im Bild.

| Dialog | Knöpfe |
|---|---|
| *Versenden …* (Sammelversand) | *n Entwürfe erzeugen* / *n E-Mails senden* / *Fehlgeschlagene erneut …*, *Als EML herunterladen* |
| *E-Mail zum Auftrag* | *Senden*, *Entwurf in Outlook*, *E-Mail-Datei* / *Entwurf öffnen*, *Teilen…*, *Ohne Anhänge* |
| *Versenden* (Liste, ohne Outlook 365) | *E-Mail öffnen*, *ohne Anhang*, *PDF herunterladen*, *E-Rechnung (XML)* |
| *PDF-Vorschau* (nach „Drucken“) | *Herunterladen* – lädt bei mehreren Dokumenten **alle** (*Alle herunterladen (n)*) |

- Schlägt etwas fehl, nennt die Meldung Auftrag und Grund (z. B. „2026_1343: Postfach nicht erreichbar“); zum Wiederholen den Dialog erneut öffnen.
- Das Ablegen im Ablageordner beim Öffnen der PDF-Vorschau läuft wie bisher, auch wenn die Vorschau sofort wieder geschlossen wird.
- Ohne den Hinweisdialog zur .eml-Datei: der Hinweis („Dateien dieses Typs immer öffnen“) steht in der Meldung.
- Funktionsschalter `transport.dialoge.schliessen` mit Recht `transport.dialoge:execute` (Migration 014 gibt es jeder Rolle, die Aufträge sieht). Aus bzw. ohne Recht bleiben die Dialoge offen und zeigen Ergebnis und Fehler wie bisher.

## Mehrere Eingangspostfächer

Stand 17.11.2026. Der Eingang kann mehrere Outlook-Postfächer abrufen, z. B. `info@euro-flex.de` und `buchhaltung@euro-flex.de`:

- **n8n** (Knoten *Konfiguration*): `POSTFAECHER = ['info@…', 'buchhaltung@…']` – jedes Postfach wird bei jedem Lauf gelesen;
  verschoben und als gelesen markiert wird im Postfach, aus dem die Mail kam (Zielordner je Postfach). Ein gestörtes Postfach hält
  die anderen nicht auf; der Fehler steht im *Ergebnis* des Laufs. Ältere Konfigurationen mit `POSTFACH` gelten weiter.
- **Portal**: Jede Lieferung trägt `postfach`; der Vorgang behält es (Schlüssel Postfach + Message-ID – dieselbe Mail in zwei
  Postfächern sind zwei Vorgänge). Unter *Einstellungen → Mail-Workflows → Eingang → Eingangspostfächer* bekommt jedes Postfach eine
  Bezeichnung („Info“, „Buchhaltung“).
- **App Posteingang**: Mit mehr als einem Postfach erscheint die Auswahl *Alle Postfächer / Info / Buchhaltung*, und jede E-Mail zeigt,
  in welchem Postfach sie ankam. `GET /eingang/vorgaenge?postfach=…` filtert; die Antwort enthält `postfaecher: [{ adresse, bezeichnung }]`
  (eingetragene, dann bisher gesehene ohne Eintrag).
- Zuordnung und Ablage arbeiten für alle Postfächer gleich.

## Eingangsrechnungen

Stand 28.11.2026. Rechnungen von Unternehmern kommen oft noch auf die frühere Firmierung und häufig als ein PDF, in dem Rechnung,
Ablieferbelege und manchmal der eigene Transportauftrag zusammenhängen. Der Posteingang prüft und zerlegt sie beim Eingang – nur
mit eingeschalteter Texterkennung, alles lokal im Container (poppler-utils: `pdfinfo`, `pdftotext`, `pdftoppm`, `pdfseparate`,
`pdfunite`; Tesseract für gescannte Seiten).

**Seiten einordnen** (`eingang/rechnungspruefung.ts`, reine Logik): Jede Seite ist Rechnung (R), Ablieferbeleg (A) oder eigener
Transportauftrag (T).
- *Transportauftrag:* die festen Texte, die das Portal selbst druckt („Transportauftrag“, „Transport Order“, „hiermit beauftragen
  wir Sie …“, „Bitte immer auf der Rechnung angeben“; Folgeseiten an der Kopfzeile „Transportauftrag <Nr.> · Fortsetzung“). Eine
  Rechnung, die den Transportauftrag nur erwähnt, bleibt Rechnung.
- *Rechnung:* das Wort Rechnung/Invoice/Gutschrift und mindestens zwei weitere Merkmale (Rechnungsnummer, Rechnungs-/Leistungsdatum,
  USt, Beträge, Zahlungsangaben, Bankverbindung). Folgeseiten mit Summen oder „Seite 2“ gehören dazu.
- *Ablieferbeleg:* Schlagworte (Lieferschein, CMR, Frachtbrief, Empfangsbestätigung, POD, Stempel …) – und alles, was weder Rechnung
  noch Transportauftrag ist, weil Belege oft Scans mit Stempel und Handschrift sind.
- Jede Seite trägt `sicher`. Nicht sicher sind z. B. viel Text ohne Merkmal direkt nach der Rechnung (AGB des Rechnungsstellers?)
  oder ein Beleg mit Rechnungsmerkmalen.

**Aufteilen:** Stecken mehrere Arten in einem PDF und ist jede Seite sicher, entstehen „<Name> – Rechnung.pdf“ und
„<Name> – Ablieferbelege.pdf“; die Seiten des Transportauftrags entfallen. Die Seiten werden unverändert übernommen (kein Neurendern).
- Das **Original bleibt unverändert im Portal**: Dokument mit Rolle `original`, Status `ignoriert` – es wird nicht abgelegt, ist aber
  im Posteingang herunterladbar; die E-Mail selbst bleibt ohnehin im Postfach. Gelöscht wird es erst, wenn keiner seiner Teile
  mehr einen Inhalt im Portal hat (E-Mail ignoriert, Aufbewahrung abgelaufen oder – mit `paperlessLoeschen` – alle Teile in
  Paperless abgelegt und im Portal gelöscht). Die Einstellungsseite weist die noch vorhandenen Originale aus
  (`originalBytes/originalDateien` in `GET /eingang/speicher`).
- Ist die Einordnung nicht eindeutig, wird nicht geteilt; am Dokument steht der Hinweis und **Aufteilen…** öffnet den Dialog mit
  dem Vorschlag je Seite (Seite ansehen, Art wählen). **Aufteilung ändern…** und **Aufteilung zurücknehmen** gehen, solange noch
  kein Teil am Auftrag liegt.
- **E-Rechnungen** (ZUGFeRD/Factur-X/XRechnung als eingebettete XML) werden nie zerlegt. PDFs über 40 Seiten oder 15 MB, geschützte
  und defekte PDFs bleiben, wie sie sind; je PDF werden höchstens 12 gescannte Seiten per Texterkennung gelesen.
- Ein getrenntes PDF nur mit Ablieferbelegen (Beispiel: Rechnung und Belege als zwei Anhänge) wird nicht geteilt und bekommt die
  Kennzeichnung „Ablieferbeleg“; ein einzelner eigener Transportauftrag die Kennzeichnung „eigener Transportauftrag“.

**Firmierung prüfen:** Der Text der Rechnungsseiten wird gegen *Stammdaten → Firma* (Name, PLZ, USt-IdNr.) und die früheren
Firmierungen gehalten. Reihenfolge: USt-IdNr. einer früheren Firmierung auf der Rechnung → **alt**; aktueller Firmenname gefunden →
**ok** (fehlt die PLZ: unklar); Name einer früheren Firmierung gefunden, der aktuelle nicht → **alt**; sonst **unklar**. Der frühere
Name wird großzügig gesucht (andere Reihenfolge, „Inh.“, Zeilenumbruch), der aktuelle streng; der Inhaber als Ansprechpartner macht
eine richtig adressierte Rechnung nicht falsch. Das Ergebnis steht am Dokument (`pruefung`), im Hinweis des Vorgangs
(„Rechnungsempfänger prüfen – …“, damit auch im Arbeitsvorrat) und als Kennzeichnung in der Liste („Alte Firmierung“ rot,
„Empfänger prüfen“ orange). Abgelegt wird wie immer nur nach Bestätigung.

**Reklamation:** Bei „alt“ legt **Reklamation als Entwurf** eine E-Mail an den Absender in den Ordner „Entwürfe“ des
Eingangspostfachs (Anbindung „Euroflex E-Mail-Versand“): Bitte um Neuausstellung mit den aktuellen Firmendaten, die beanstandete
Rechnung im Anhang, keine Kopie an die feste zweite Adresse. Mit `firmierungAktion = entwurf` geschieht das schon beim Eingang (einmal
je E-Mail; ein Fehler steht im Hinweis). Gesendet wird immer von Hand.

Migration `024_eingangsrechnung.sql`: `eing_dokumente.teil_von`, `rolle`, `seiten`, `pruefung`; `eing_vorgaenge.reklamation_am/_von`.
Dateien: `eingang/rechnungspruefung.ts` (Regeln), `eingang/rechnung.ts` (PDF-Werkzeuge, Reklamation), `eingang/aufteilen.ts` (von
Hand), `server/src/lib/texterkennung.ts` (`pdfSeitenTexte`, `pdfSeitenAuswahl`, `pdfHatERechnung`), Oberfläche
`web/eingang/AufteilenDialog.tsx`. Test `server/test/transport_eingangsrechnung.test.ts` (das Zerlegen selbst läuft nur, wo
poppler-utils installiert ist – lokal und im Container, nicht in der CI).

## Dateien

| Datei | Inhalt |
|---|---|
| `modules/transport/server/migrations/011_mailworkflows.sql` | Tabellen, Rechte für bestehende Rollen |
| `modules/transport/server/mailworkflows.ts` | Rechte-, Schalter-Konstanten, Einstellungen |
| `modules/transport/server/eingang/` | `logik.ts` (Zuordnung, rein), `verarbeitung.ts`, `routes.ts` |
| `modules/transport/server/sammelversand.ts` | Vorschau, Ausführen, EML |
| `modules/transport/web/eingang/Posteingang.tsx` | App Posteingang |
| `modules/transport/web/MailWorkflowsTab.tsx` | Einstellungen |
| `modules/transport/web/VersandDialog.tsx` | Dialog „Versenden…“ |
| `docs/n8n/euroflex-maileingang.json`, `docs/n8n/EUROFLEX-MAILEINGANG.md` | n8n-Workflow Eingang |
| `server/test/transport_eingang.test.ts`, `server/test/transport_sammelversand.test.ts`, `server/test/n8n_euroflex_maileingang.test.ts` | Tests |
