# Euroflex – Auftragsliste: Lade-/Entladezeiten und Abrechnungsstatus

Stand: 31.12.2026 · Modul `modules/transport` · Migration `012_abrechnungsstatus.sql`

## Was sich in der Liste ändert

| Bereich | Anzeige |
|---|---|
| Spalte **Route · Laden / Entladen** | Zeile 1: Orte wie bisher (Ladestelle → Entladestelle 1 → Entladestelle 2). Zeile 2: **Laden** = Datum und Zeit des ersten Stops, **Entladen** = Datum und Zeit der letzten Entladestelle, z. B. `↑ Mi 18.11. 07:00–08:30 · ↓ Mi 18.11. 12:30`. Die Zeit ist das freie Zeitfeld des Stops (Uhrzeit oder Zeitfenster). Die eigene Spalte „Ladedatum“ entfällt dann. |
| Spalte **Abrechnung** | Drei Symbole in einer Zelle: **angelegt · abgerechnet · bezahlt**, darunter ein kurzer Hinweis („fällig 01.12.“, „bezahlt 16.11.“, „5 Tage überfällig“, „ohne Rechnung“). Der Tooltip nennt Datum bzw. Rechnungsnummer. |
| Spalte **Auftrag** – Belege | Neben der Auftragsnummer kleine Marken, **nur wenn Belege da sind**: Eingangskorb + Zahl = Dokumente in Paperless, die aus dem **Posteingang** (E-Mails) am Auftrag abgelegt wurden; Dokumente-Symbol + Zahl = **eigene Ablage** in Paperless (gedruckte/versendete Transportaufträge, Lieferscheine, Rechnungen, von Hand abgelegte Dokumente). Tooltip mit beiden Zahlen. Der lokale Ablageordner zählt nicht – Ziel ist Paperless; Altaufträge mit lokaler Ablage bleiben ohne Marke. |
| **Fahrten** | „n Fahrten“ klappt je LKW eine Zeile mit Haken „Rechnung da“ auf; Filter **Unternehmerrechnung**. |
| **Grüne Zeile** „bereit“ | Papiere aus dem Posteingang geprüft und in Paperless, siehe „Bereit zur Rechnung“. Filter *Status → Bereit zur Rechnung*. |
| Filter **Monat** | Anlagedatum, neben *Geschäftsjahr*, mit Zahl der Aufträge je Monat, siehe [Filter „Monat“](transport/auftragsliste-filter-monat.md). |
| Filter **Posteingang** | *Mit Vorschlag* = Aufträge mit oranger Marke, siehe [Vorschläge in der Auftragsliste](transport/posteingang-vorschlaege-in-der-auftragsliste.md). |
| Filter **Rückmeldung** | *Heute fällig · Fehlt noch · Problem oder Antwort prüfen* – blendet die Spalten „Rückmeldung Laden/Entladen“ ein, auf dem Handy Karten, siehe [Erinnerung an Frachtführer](transport/erinnerung-an-frachtfuehrer.md). |
| Filter **Zahlung** | Alle · Nur angelegt · Abgerechnet, nicht bezahlt · Zahlung überfällig · Bezahlt. Wird in Varianten gespeichert. |
| Menü **Zahlung** | *Als bezahlt markieren …* (Datum wählen, Vorgabe heute) und *Zahlung zurücknehmen* für die ausgewählten fakturierten Aufträge. |

### Symbole

| Zustand | Aussehen |
|---|---|
| erledigt (angelegt, abgerechnet) | blau gefüllt |
| bezahlt | grün gefüllt |
| noch offen | grau gestrichelt umrandet |
| Zahlung überfällig | orange gefüllt |

## Regeln

- **Fällig** = Rechnungsdatum + Zahlungsziel aus *Einstellungen → Euroflex → Firma und Bank*.
- **Überfällig** erst **mehr als 3 Tage nach Fälligkeit** (`KULANZ_TAGE` in `modules/transport/server/abrechnung.ts`). Bis einschließlich dem 3. Tag gilt die Rechnung als „abgerechnet“.
- **Ohne Rechnung abgeschlossen** (früher „mit 0 Euro ausgebucht“) braucht keine Zahlung und wird **direkt als bezahlt** angezeigt. Es gibt dafür kein eigenes Symbol, nur den Hinweis „ohne Rechnung“.
- Der Zahlungseingang gilt für die **Rechnung**: Bei einer Sammelrechnung bekommen alle ihre Aufträge dasselbe Datum, auch nicht ausgewählte.
- Das Zahlungsdatum darf nicht in der Zukunft und nicht vor dem Rechnungsdatum liegen.
- *Rechnung entfernen* löscht auch den Zahlungseingang.
- Beim SAP-Neuaufbau (Datenimport „Ersetzen“) wird der im Portal erfasste Zahlungseingang zurückgeschrieben, wenn der Auftrag dieselbe Rechnungsnummer behält.

## Technik

- Spalte `transport.auftraege.bezahlt_am` (Datum, leer = nicht bezahlt), Änderungsbeleg `ZAHLUNG_ERFASST` / `ZAHLUNG_ZURUECKGENOMMEN`.
- `GET /api/m/transport/auftraege` liefert je Auftrag zusätzlich `laden`, `entladen` (`{ datum, zeit }`) und `abrechnung` (`{ status, faellig, tageUeberfaellig, bezahltAm, ohneRechnung }`) – jeweils nur mit dem passenden Recht.
- `POST /api/m/transport/zahlungen` `{ auftraege: string[], bezahltAm: 'JJJJ-MM-TT' | null }`.
- Logik: `modules/transport/server/abrechnung.ts` (Status, Termine), Anzeige: `modules/transport/web/termin.ts`. Tests: `server/test/transport_abrechnung.test.ts` (ohne Datenbank) und `server/test/transport.test.ts` (Integration).

## Rechte & Funktionsschalter

Abschaltbar unter *Administration → Einstellungen → Funktionen → Euroflex → Aufträge*; die Rechte vergibt die Rollenpflege (*Euroflex → Aufträge*).

| Funktion | Recht | aus = |
|---|---|---|
| `transport.liste.ladezeiten` Lade- und Entladezeiten in der Auftragsliste | `transport.ladezeiten:display` | Spalte Route nur mit Orten, Spalte „Ladedatum“ wie bisher |
| `transport.liste.abrechnung` Abrechnungsstatus in der Auftragsliste | `transport.abrechnung:display` | keine Spalte „Abrechnung“, kein Filter „Zahlung“; schaltet auch die Zahlungserfassung ab |
| `transport.liste.belege` Belege in Paperless in der Auftragsliste | `transport.belege:display` (Migration `transport/025` → alle Rollen mit „Aufträge anzeigen“) | Spalte „Auftrag“ nur mit Nummer und Kennzeichen |
| `transport.zahlungen` Zahlungseingang erfassen | `transport.zahlungen:edit` (setzt `transport.abrechnung:display` voraus) | kein Menü „Zahlung“, `POST /zahlungen` antwortet mit 403 |

Migration 012 gibt die beiden Anzeigerechte jeder Rolle, die Aufträge sieht, und `transport.zahlungen:edit` jeder Rolle, die Rechnungen erstellen darf – niemand verliert etwas.

## Belege in Paperless (Spalte „Auftrag“)

- Quelle ist die Verknüpfung Auftrag ↔ Paperless-Dokument im Portal (`transport.auftrag_dokumente`). Ein Dokument zählt als
  **Posteingang**, wenn es aus einer E-Mail abgelegt wurde (`transport.eing_dokumente.paperless_id`), sonst als **eigene Ablage**.
- Gezählt wird beim Laden der Liste in einer Abfrage für alle angezeigten Aufträge – kein Aufruf von Paperless je Zeile.
- Dokumente, die nur direkt in Paperless über das Feld „Auftrag“ zugeordnet wurden (ohne Verknüpfung im Portal), zählen nicht.
  Sie erscheinen weiterhin im Auftrag unter „Dokumente“.
- Code: `modules/transport/server/belege.ts`, `modules/transport/web/belege.ts`, Test `transport_auftragsliste_belege`.


## Bereit zur Rechnung (grüne Zeile)

Stand 25.12.2026. `GET /auftraege` liefert mit dem Recht `transport.belege:display` je Auftrag `bereit: { rechnungen, belege } | null`.

- **Bereit** = offen (keine Rechnung, keine in Korrektur, nicht abgeschlossen), „Dokumente fehlen“ aus, mindestens ein mit dem Auftrag
  verknüpftes Paperless-Dokument aus dem Posteingang mit `eing_dokumente.rolle` *rechnung* oder *ablieferbeleg*, keine offene E-Mail.
- **Offene E-Mail** = Vorschlag ab der Schwelle (wie die orange Marke), vorgemerkt, Status *fehler* oder erst teilweise abgelegt.
  Unsichere Vorschläge halten den Auftrag nicht auf.
- Die Bestellung des Kunden zählt nicht (sonst wäre jeder „Auftrag aus Posteingang“ sofort grün), ebenso E-Mail-PDF, eigene Ausdrucke
  und von Hand hochgeladene Dateien. Ein Scan ohne lesbaren Text zählt wie in `rechnungspruefung.ts` als Ablieferbeleg.
- **Mehrere Fahrten:** statt der Papiere zählen die Haken „Rechnung da“; bereit erst, wenn jede Fahrt abgehakt ist, siehe
  [Mehrere Fahrten](transport/mehrere-fahrten-in-einem-auftrag.md).
- Nur Anzeige, keine Sperre. Nie nur Farbe: dazu Häkchen und Text in der Spalte Rechnung, in der Baumansicht unter der Nummer.
- Code: `server/fakturabereit.ts`, `web/bereit.ts` (Plugin für die Zeilenklasse), `web/bereit.css`. Test `transport_datev_bereit`.
- Die Spalte Auftrag ist breiter und bricht die Marken nicht mehr um (die Zeile war bei drei Marken abgeschnitten).
