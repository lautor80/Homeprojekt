# Erinnerung an Frachtführer am Lade- und Entladetag

Seit 31.12.2026. Jeden Tag um 11:30 bittet das Portal jeden Frachtführer (Unternehmer), der heute lädt oder entlädt, per E-Mail um ein kurzes
Update. Er antwortet über einen persönlichen Link ohne Anmeldung oder mit einem kleinen Formular in der E-Mail; Eindeutiges trägt das Portal
selbst ein. Die Disposition sieht je Fahrt, ob die Rückmeldung fehlt, in Ordnung ist oder ein Problem nennt, und kann alles von Hand setzen.
Bedienung: Anwenderhandbuch, Kapitel *Auftragsliste* und *Auftrag erfassen und bearbeiten*.

## Regeln

| Frage | Regel |
|---|---|
| Wer wird erinnert? | Fahrten offener Aufträge (nicht fakturiert, nicht ausgeblendet, nicht `nicht_erinnern`) mit Lade- oder Entladedatum heute |
| Welcher Termin? | Laden = Ladedatum der Fahrt, sonst erster Stop. Entladen = Entladedatum der Fahrt, sonst letzte Entladestelle. Lädt eine Fahrt später, als der Auftrag entlädt, und hat kein eigenes Entladedatum, ist ihr Entladetag unbekannt: keine Erinnerung |
| Wie viele E-Mails? | eine je Frachtführer (gleiche E-Mail-Adressen) mit allen Terminen; Sprache wie beim Versand (Deutschland = Deutsch, sonst Englisch) |
| Zweites Mal? | Der Job lässt aus, wer für den Termin schon erinnert wurde, „in Ordnung“ ist oder ein Problem gemeldet hat. *Nochmal erinnern* lässt nur „in Ordnung“ aus. Gescheiterte E-Mails versucht der nächste Lauf erneut |
| Termin verschoben? | Eine Rückmeldung gilt nur für das Datum, zu dem sie erfasst wurde (`rueckmeldungen.datum`). Am neuen Tag wird wieder erinnert |
| Keine Adresse? | keine E-Mail; Hinweis in der Liste und im Jobprotokoll |
| Wochenende, Feiertag? | keine Sonderregel: ohne Termin heute geht nichts hinaus |

Versendet wird über den vorhandenen Weg `euroflexMailSenden` (n8n-Workflow *Euroflex Mailversand*), **ohne** Kopie an die feste zweite Adresse,
sonst läge jede Erinnerung in der Ablage. Jede E-Mail steht im Mailprotokoll.

## Antwort des Frachtführers

Jede Erinnerung bekommt einen eigenen Link und eine eigene Referenz `EF-…` (`transport.erinnerung_links`). Beide gelten nur für die Termine
dieser E-Mail. Der Baustein `{ANTWORT}` im E-Mail-Text setzt Link und Formular ein; fehlt er in einem selbst geänderten Text, stehen sie am Ende.

```mermaid
flowchart LR
  M[Erinnerung<br/>Link + Formular] --> S[Seite /rueckmeldung]
  M --> A[Antwort-E-Mail]
  A --> N[n8n Maileingang<br/>alle 15 Minuten] --> P[Portal liest Formular]
  S --> R{von Hand schon<br/>etwas eingetragen?}
  P -->|eindeutig| R
  P -->|nicht eindeutig| H[Hinweis „Antwort: …“<br/>am Auftrag]
  R -->|nein| T[Status gesetzt]
  R -->|ja| H
```

### Antwortseite

`/rueckmeldung?t=…`, öffentlich, deutsch oder englisch (umschaltbar), Sie-Form.

- Zeigt Firma und Telefon aus *Firma und Bank* und je Termin: Laden oder Entladen, Ort, Datum, geplante Zeit, Auftragsnummer, Kennzeichen. **Kein Kunde, kein Preis, keine internen Notizen.**
- *Ist geladen* / *Ist entladen* = ein Tipp. *Kommt später* verlangt eine Uhrzeit und wird als Problem mit Notiz „kommt später, ca. 14:30 Uhr“ gespeichert. *Problem* verlangt eine Notiz.
- Der Link gilt 3 Tage; in der Datenbank steht nur sein Hash. Höchstens 120 Aufrufe und 60 Meldungen je Verbindung und Stunde (`server/src/bremse.ts`).
- Verschobener Termin: nur ein Hinweis. Auftrag abgeschlossen oder anderer Frachtführer eingetragen: keine Einzelheiten mehr.
- Voraussetzung: *Einstellungen → Allgemein → Portal-Adresse* ist gesetzt und aus dem Internet erreichbar. Ohne Portal-Adresse enthält die E-Mail nur das Formular.

### Antwortformular

Je Termin eine Zeile `2026_0012-1 Entladen >>> `; der Frachtführer schreibt dahinter oder darunter.

| Antwort | Wirkung |
|---|---|
| „OK“, „geladen“, „entladen“ (beim Entladen), „erledigt“, „done“ … und sonst nichts | in Ordnung |
| nur eine Uhrzeit: „14:30“, „ca. 14.30 Uhr“, „9 Uhr“ | Problem, „kommt später, ca. … Uhr“ |
| alles andere, auch „geladen 14:30“ oder „ok, aber …“ | Status bleibt, am Auftrag steht „Antwort: …“ mit *Geprüft* |
| Formular leer, dafür Text darüber | gilt für alle Termine als „Antwort: …“; nur bei einem einzigen Termin zählt ein klares „OK“ oder eine Uhrzeit |

- Erkannt wird die Antwort an der Referenz in Betreff oder Text. Der Absender muss die angeschriebene Adresse sein oder dieselbe Firmen-Domain haben (nicht bei gmail.com, gmx.de usw.), sonst wird nichts abgehakt, nur angezeigt.
- Abwesenheitsnotizen zählen nicht. Eine ältere E-Mail überschreibt keine neuere Meldung.
- Ist alles eindeutig und hängt nichts an, gilt die E-Mail im Posteingang als erledigt (Status *Ignoriert* mit Hinweis) und erscheint nicht in der Prüfliste.
- **Voraussetzung:** n8n ruft das Absender-Postfach der Erinnerung ab. Damit nicht die ganze Post der Disposition ins Portal kommt, im Knoten *Konfiguration* die Betreffregel setzen: [EUROFLEX-MAILEINGANG.md](../n8n/EUROFLEX-MAILEINGANG.md#3-workflow-importieren-und-eintragen). Abgerufen werden nur **ungelesene** E-Mails: Wer eine Antwort vorher in Outlook öffnet, muss sie danach von Hand abhaken.

## Einstellungen und Schalter

*Einstellungen → Euroflex → Mail-Workflows → Erinnerung an Frachtführer* (`workflow_einstellungen.erinnerung`):

| Feld | Standard | Bedeutung |
|---|---|---|
| `laden`, `entladen` | ja | an welchen Tagen erinnert wird |
| `modus` | `entwurf` | `senden` wirkt nur mit Funktion „Automatisch senden“; beim Knopf zusätzlich Recht `transport.versandsenden:execute` |
| `absender` | leer | festes Postfach, weil beim Job niemand angemeldet ist. **Leer = der Job ruht** |
| Uhrzeit | 11:30 | kein eigenes Feld: liest und schreibt den Plan des Jobs `transport.erinnerung` (`core.jobs`) |

Funktion `transport.erinnerung` (*Administration → Funktionen*) schaltet Job, Filter, Spalten und den Abschnitt im Auftrag zusammen ab. Funktion
`transport.erinnerung.antwort` schaltet nur Antwortseite und Formular ab; dann bittet die E-Mail wie zuvor um „eine kurze Antwort“.
Text: *E-Mail-Texte → Erinnerung an Frachtführer* (Art `U`, Platzhalter `{ANREDE}`, `{TERMINE}`, `{ANTWORT}`).

## API

| Route | Recht | Zweck |
|---|---|---|
| `PUT /auftraege/:nr/fahrten/:pos/rueckmeldung/:art` `{ status, notiz }` | `transport.auftraege:edit` | `art` L oder E, `status` offen, ok oder problem; sofort gespeichert, mit Änderungsbeleg |
| `GET /erinnerungen/heute` | `transport.auftraege:display` | `{ fehlt, problem, antworten }` für den Hinweis über der Liste, über alle Jahre |
| `POST /erinnerungen` `{ auftraege }` | `transport.versand:execute` | *Nochmal erinnern* |
| `GET /rueckmeldung?t=` | öffentlich (Link) | Termine der Antwortseite |
| `POST /rueckmeldung` `{ t, nr, status, uhrzeit, notiz }` | öffentlich (Link) | Meldung; `status` ok, spaeter oder problem |

Liste und Auftrag liefern `rueckmeldungen` je Fahrt mit.

## Dateien

| Datei | Inhalt |
|---|---|
| `modules/transport/server/migrations/027_erinnerung.sql` | `transport.rueckmeldungen`, `fahrten.entladedatum`, `auftraege.nicht_erinnern`, Mailtexte |
| `modules/transport/server/erinnerung-logik.ts` | Regeln und E-Mail-Text ohne Datenbank |
| `modules/transport/server/erinnerung.ts` | Job, Speichern, Routen |
| `modules/transport/server/migrations/028_erinnerung_antwort.sql` | `transport.erinnerung_links`, `rueckmeldungen.quelle` und `.antwort`, Platzhalter `{ANTWORT}` |
| `modules/transport/server/erinnerung-antwort-logik.ts` | Formular bauen und lesen, ohne Datenbank |
| `modules/transport/server/erinnerung-antwort.ts` | Link, öffentliche Routen, Übernahme aus dem Posteingang |
| `modules/transport/web/RueckmeldungSeite.tsx` | Antwortseite |
| `modules/transport/web/rueckmeldung.ts`, `RueckmeldungFeld.tsx` | Filter, Auswahl, Karten für das Handy |
| `server/test/transport_erinnerung.test.ts` | Tests |

## Grenzen

- Der Versand über Outlook und der Abruf durch n8n sind nur mit nachgestellten Gegenstellen getestet.
- Wer den Link weitergibt, gibt auch das Melden für diese Termine weiter. Mehr als die Angaben aus der E-Mail ist darüber nicht zu sehen.
- Im Modus „Entwurf“ heißt „Entwurf 11:30“ nicht, dass die E-Mail gesendet wurde: Das weiß nur Outlook.
