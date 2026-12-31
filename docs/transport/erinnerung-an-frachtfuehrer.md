# Erinnerung an Frachtführer am Lade- und Entladetag

Seit 31.12.2026. Jeden Tag um 11:30 bittet das Portal jeden Frachtführer (Unternehmer), der heute lädt oder entlädt, per E-Mail um ein kurzes
Update. Die Disposition hält je Fahrt fest, ob die Rückmeldung fehlt, in Ordnung ist oder ein Problem nennt.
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

## Einstellungen und Schalter

*Einstellungen → Euroflex → Mail-Workflows → Erinnerung an Frachtführer* (`workflow_einstellungen.erinnerung`):

| Feld | Standard | Bedeutung |
|---|---|---|
| `laden`, `entladen` | ja | an welchen Tagen erinnert wird |
| `modus` | `entwurf` | `senden` wirkt nur mit Funktion „Automatisch senden“; beim Knopf zusätzlich Recht `transport.versandsenden:execute` |
| `absender` | leer | festes Postfach, weil beim Job niemand angemeldet ist. **Leer = der Job ruht** |
| Uhrzeit | 11:30 | kein eigenes Feld: liest und schreibt den Plan des Jobs `transport.erinnerung` (`core.jobs`) |

Funktion `transport.erinnerung` (*Administration → Funktionen*) schaltet Job, Filter, Spalten und den Abschnitt im Auftrag zusammen ab.
Text: *E-Mail-Texte → Erinnerung an Frachtführer* (Art `U`, Platzhalter `{ANREDE}`, `{TERMINE}`).

## API

| Route | Recht | Zweck |
|---|---|---|
| `PUT /auftraege/:nr/fahrten/:pos/rueckmeldung/:art` `{ status, notiz }` | `transport.auftraege:edit` | `art` L oder E, `status` offen, ok oder problem; sofort gespeichert, mit Änderungsbeleg |
| `GET /erinnerungen/heute` | `transport.auftraege:display` | `{ fehlt, problem }` für den Hinweis über der Liste, über alle Jahre |
| `POST /erinnerungen` `{ auftraege }` | `transport.versand:execute` | *Nochmal erinnern* |

Liste und Auftrag liefern `rueckmeldungen` je Fahrt mit.

## Dateien

| Datei | Inhalt |
|---|---|
| `modules/transport/server/migrations/027_erinnerung.sql` | `transport.rueckmeldungen`, `fahrten.entladedatum`, `auftraege.nicht_erinnern`, Mailtexte |
| `modules/transport/server/erinnerung-logik.ts` | Regeln und E-Mail-Text ohne Datenbank |
| `modules/transport/server/erinnerung.ts` | Job, Speichern, Routen |
| `modules/transport/web/rueckmeldung.ts`, `RueckmeldungFeld.tsx` | Filter, Auswahl, Karten für das Handy |
| `server/test/transport_erinnerung.test.ts` | Tests |

## Grenzen

- Antworten werden nicht gelesen. Der Posteingang holt nur ausgewählte Postfächer und Absender, deshalb wird von Hand abgehakt.
- Im Modus „Entwurf“ heißt „Entwurf 11:30“ nicht, dass die E-Mail gesendet wurde: Das weiß nur Outlook.
