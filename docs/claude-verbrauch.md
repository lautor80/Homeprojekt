# Claude-Verbrauch je API-Schlüssel

Stand: 2026-12-24 · Ort: Administration → Einstellungen → *Anwendung* → **Claude-Verbrauch**

## Zweck

Das Portal ruft Claude (Anthropic) aus mehreren Anwendungen auf (z. B. Spielbericht lesen bei TC Oberthal, Auftrag aus Beleg
bei Euroflex). Das Kapitel zeigt, wie viele Tokens je API-Schlüssel, je Modell und je Tag verbraucht wurden – getrennt je
Anwendung, damit z. B. der Vorstand des Vereins nur den Verbrauch des Vereins sieht.

## Datenquelle

Usage-API von Anthropic (Admin-API):

- `GET https://api.anthropic.com/v1/organizations/usage_report/messages` mit `group_by[]=api_key_id`,
  `group_by[]=model`, seitenweise über `page`/`next_page`.
- **Bucket-Breite:** Anthropic liefert einen Bucket erst, wenn er zu Ende ist – Tagesbuckets (`bucket_width=1d`) reichen
  also nur bis gestern. Darum holt ein Abruf (`abrufPlan`) drei Abschnitte und summiert sie je Tag: abgeschlossene Tage
  als `1d`, den heutigen UTC-Tag bis zur letzten vollen Stunde als `1h`, die laufende Stunde bis zur letzten vollen Minute
  als `1m`. So zählt der heutige Tag wie in der Console und beim Guthaben mit. Anthropic meldet Verbrauch mit etwa
  30 Minuten Verzögerung; der nächste Abruf ersetzt den Tag vollständig.
- `GET https://api.anthropic.com/v1/organizations/api_keys` für die Namen der Schlüssel (seitenweise über `after_id`).
- Anmeldung mit Header `x-api-key: <Admin-Schlüssel>` und `anthropic-version: 2023-06-01`.

Voraussetzung: eine **Organisation** bei Anthropic und ein **Admin-Schlüssel** (`sk-ant-admin…`), den nur Mitglieder mit
Admin-Rolle in der Claude Console anlegen können. Einzelkonten haben keine Admin-API.

Gespeichert wird je Tag (UTC), API-Schlüssel und Modell: Input (ohne Cache), Output, Cache schreiben (5 Minuten + 1 Stunde),
Cache lesen. Ein Abruf ersetzt den abgerufenen Zeitraum vollständig – so wirkt auch eine geänderte Auswahl der Schlüssel.
Verbrauch ohne API-Schlüssel (z. B. Workbench in der Console) erscheint als „ohne API-Schlüssel (Console)“, aber nur, wenn
keine Auswahl eingetragen ist.

## OpenAI

Das Portal ruft OpenAI **nicht selbst** auf. Kosten entstehen im n8n-Workflow „TCO Paperless Qualifizierung“, der jedes neue
Dokument in Paperless ausliest (Datum, Betrag, Positionen; `docs/n8n/QUALIFIZIERUNG.md`). Damit sie bei den KI-Kosten nicht
fehlen, holt das Portal sie von OpenAI ab, sobald im Panel „Zugang zu OpenAI“ ein Admin-Schlüssel steht:

- `GET https://api.openai.com/v1/organization/costs` mit `group_by[]=project_id`, `api_key_id`, `line_item`, Tagesbuckets
  (UTC), seitenweise über `page`/`next_page`. Das sind die **von OpenAI berechneten Kosten** in USD, keine Listenpreise –
  eine Preistabelle ist nicht nötig. Rechnet OpenAI nicht in USD ab, meldet der Abruf einen Fehler.
- Der Posten („gpt-4o-2024-08-06, input“) wird in Modell und Token-Art zerlegt. Tokens zählen nur, wenn OpenAI die Menge in
  Tokens angibt, die Kosten immer.
- `GET /v1/organization/projects` und `…/projects/<id>/api_keys` für die Namen. Darf der Schlüssel sie nicht lesen, stehen
  die Ids in der Tabelle; mit eingetragener Auswahl ist es ein Fehler. Gelöschte Schlüssel haben keinen Namen mehr –
  in der Auswahl dann die Id oder das Projekt eintragen.
- **Admin-Schlüssel** (`sk-admin-…`): platform.openai.com → Settings → Organization → Admin keys, nur als Inhaber der
  Organisation. Der Projekt-Schlüssel, mit dem n8n arbeitet, reicht nicht.
- **Auswahl:** Name oder Id von API-Schlüsseln oder Projekten; leer = alle Kosten der Organisation.
- **Anzeige:** Claude und OpenAI je in einem eigenen Block; Tabellen mit Spalte „Anbieter“;
  Diagramm gestapelt. Die Karte „KI-Verbrauch“ der Startseite zeigt je Anbieter Restguthaben und Reichweite (ohne
  Startguthaben die Kosten der letzten 30 Tage) und darunter die Kosten je Tag der letzten 30 Tage, gestapelt nach Anbieter.
- **Guthaben:** Panel „Guthaben bei OpenAI“ mit Startdatum, Startguthaben und automatischer Aufladung, getrennt von Claude. Rechnung und
  Prognose wie dort (`guthabenBerechnen`, `prognoseBerechnen`), ohne Saisonzuschlag. Abgezogen werden nur die Kosten der ausgewählten
  Schlüssel. Ein monatliches Limit der Aufladung bei OpenAI wird nicht berücksichtigt. `PUT /api/kiverbrauch/:modul/guthaben-openai`,
  Migration `041_ki_openai_guthaben.sql`.
- **Hinweis „Nicht mitgezählt“:** Meldet OpenAI Kosten für Schlüssel außerhalb der Auswahl, stehen sie nach dem Abruf mit Name und Betrag
  oben im Kapitel (`kostenAusgelassen`, Spalte `openai_ausgelassen`). Anlass am 24.12.2026: OpenAI zeigte 1,11 $ für den neuen Schlüssel
  „Paperless_GPT“, das Portal 0 $, weil nur ältere Schlüssel eingetragen waren.
- Ein Abruf („Jetzt abrufen“, täglicher Job) holt beide Anbieter. Scheitert einer, bleiben die Daten des anderen aktuell;
  der Fehler steht je Anbieter im Kapitel.
- Ablage: `core.ki_verbrauch` mit `anbieter` und `kosten_usd`, Zugang in `core.ki_zugang` (`openai_admin_secret` maskiert und
  verschlüsselt wie der von Anthropic), Migration `040_ki_openai.sql`, `PUT /api/kiverbrauch/:modul/zugang-openai`.

## Bedienung

| Bereich | Was |
|---|---|
| Zeitraum | Dieser Monat, Letzter Monat, Letzte 7 Tage, Letzte 30 Tage, Dieses Jahr |
| Kennzahlen | je Anbieter (Claude, OpenAI) ein eigener Block: Kosten, Tokens (Input, Output, Cache), Guthaben und Reichweite; darunter die Summe beider |
| Diagramm mit Zeitleiste | Säulen, gestapelt nach Anbieter (Claude, OpenAI), je **Tag** (gewählter Zeitraum), je **Monat** (12 Monate bis zum Ende des Zeitraums) oder je **Jahr** (bis 5 Jahre, ab dem ersten Jahr mit Verbrauch), umschaltbar zwischen **Tokens** und **Kosten**; Tooltip mit Tokens und Kosten. Monat/Jahr zeigen, was gespeichert ist – ältere Daten mit „Jetzt abrufen“ bei Zeitraum „Dieses Jahr“ (bis 366 Tage) nachholen. Logik `verlaufZeitraum`/`verdichten` in `claudeZeitraum.ts`, Diagramm `web/src/components/Saeulen.tsx` (Farben und Achse aus `components/diagramm.ts`, auch von den Zählerständen genutzt) |
| Je API-Schlüssel | Name (sonst Id), Input, Output, Cache schreiben, Cache lesen, Summe |
| Je Modell | dieselben Spalten je Modell |
| Jetzt abrufen | holt die letzten 62 Tage (beim Zeitraum „Dieses Jahr“ 366 Tage) – nur mit Recht „pflegen“ |
| Zugang zu Anthropic | Admin-Schlüssel (maskiert), „Nur diese API-Schlüssel“ (Name oder Id, durch Komma; leer = alle) |

## Rechte und Schalter

| Anwendung | Ansehen | Pflegen und abrufen | Funktion „Täglicher Abruf“ |
|---|---|---|---|
| TC Oberthal | `tco.kiverbrauch:display` | `tco.kiverbrauch:edit` | `tco.kiverbrauch.abruf` |
| Euroflex | `transport.kiverbrauch:display` | `transport.kiverbrauch:edit` | `transport.kiverbrauch.abruf` |
| Vermietung | `miete.kiverbrauch:display` | `miete.kiverbrauch:edit` | `miete.kiverbrauch.abruf` |

Die Rechte stehen in der Rollenpflege je Anwendung im Bereich „Einstellungen“, App „Claude-Verbrauch“. In
Administration → Einstellungen → Funktionen lässt sich je Anwendung die ganze App „Claude-Verbrauch“ abschalten (Kapitel
und Routen weg, auch für Administratoren, kein täglicher Abruf) oder nur der „Tägliche Abruf“.

## Täglicher Abruf

Job `core.kiverbrauch.abruf` „Claude-Verbrauch abrufen“ (Administration → System → Jobs), Standard täglich 04:47:
für jede Anwendung mit Admin-Schlüssel, eingeschalteter App und eingeschaltetem „Täglicher Abruf“ die letzten 7 Tage.
Ohne solche Anwendung endet der Lauf leer (wird nicht aufbewahrt). Fehler einer Anwendung brechen die anderen nicht ab
(Status WARNUNG) und stehen zusätzlich im Kapitel.

## Sicherheit und Ablage

- `core.ki_zugang` (Schlüssel `modul`): Admin-Schlüssel in `admin_secret` – in Änderungsbelegen (Objekt `KI_ZUGANG`) und in
  der Tabellenansicht maskiert, in der Oberfläche nur als `********`. Beim Sichern bedeutet `********` „unverändert“,
  leer „entfernen“.
- `core.ki_verbrauch` (Schlüssel `modul, anbieter, tag, api_key_id, modell`): die Zahlen. Beide Tabellen sind Teil der Sicherung.
- Nach außen gehen nur die Abrufe an `api.anthropic.com` und, wenn eingerichtet, `api.openai.com`; Inhalte von Nachrichten liefert die Usage-API nicht.

## Kosten und Guthaben

- **Kosten** in USD zu Listenpreisen der Claude API (platform.claude.com/docs/en/about-claude/pricing, Stand Dezember 2026),
  Tabelle `PREISE` in `server/src/lib/kiverbrauch-logik.ts`, Schlüssel = Modell-Id ohne `claude-` und ohne Datumsendung
  (`claude-opus-4-20250514` → `opus-4`). Vereinfachungen: Cache-Schreiben zum 5-Minuten-Preis (gespeichert ist die Summe aus
  5 Minuten und 1 Stunde), Haiku 5.5 zur Stufe bis 100.000 Tokens, ohne Batch-Rabatt, Datenresidenz- und Fast-Mode-Zuschläge.
  Ein Modell ohne Eintrag erscheint mit „*“ und Hinweis und zählt nicht zu den Kosten – Preis in `PREISE` ergänzen.
- **Guthaben** (Panel „Guthaben“, Recht `:edit` zum Pflegen): Startdatum, Startguthaben, optional automatische Aufladung
  (Schwelle, Zielbetrag). Berechnung `guthabenBerechnen`: ab dem Startdatum (UTC, einschließlich) Tag für Tag die Kosten
  abziehen; erreicht der Stand die Schwelle, wird auf den Zielbetrag aufgefüllt (Betrag = Ziel − Stand, Tag wird angezeigt).
  Ohne Aufladung kann der Stand negativ werden. Die Admin-API von Anthropic liefert **kein** Guthaben (auch nicht die
  Spend-Limits-API) – die Zahl ist eine Schätzung; bei Abweichung zur Console Startdatum und Betrag neu eintragen.
  Übliche Gründe für kleine Abweichungen: Verbrauch der letzten ~30 Minuten fehlt noch, der letzte Abruf ist älter
  („Stand …“ – der Job läuft nur einmal täglich, sonst „Jetzt abrufen“), Kosten außerhalb der Tokens (Websuche,
  Code-Ausführung) und Zuschläge, die die Listenpreise nicht abbilden.
  Spalten in `core.ki_zugang` (Migration `022_ki_guthaben.sql`), `PUT /api/kiverbrauch/:modul/guthaben`.
- Beispiel TC Oberthal: Start 20 $ am 06.12.2026, Aufladung bei 5 $ auf 20 $.
- **Prognose** (Kachel „Reicht bis“ bzw. „Nächste Aufladung“ und Satz im Panel „Guthaben“): `prognoseBerechnen` rechnet bei
  jeder Auswertung aus dem Stand des **letzten Abrufs** – also mit jedem Abruf (täglicher Job oder „Jetzt abrufen“) neu.
  Grundverbrauch je Tag = Kosten seit dem Startdatum ÷ Zeit vom Startdatum (00:00 UTC) bis zum Abruf (mindestens 1 Tag).
  Optional **Saisonzuschlag** ($ je Woche, Monat von–bis, auch über den Jahreswechsel): in diesen Monaten kommt je Tag
  Zuschlag ÷ 7 dazu – z. B. TC Oberthal Mai bis Oktober 2 Spielberichte je Wochenende à ca. 0,02 $ = 0,04 $ je Woche.
  Dann Tag für Tag abziehen: mit automatischer Aufladung bis zur Schwelle (Datum und Betrag der nächsten Aufladung),
  sonst bis 0 („Reicht bis“). Horizont 5 Jahre. Unter 14 Tagen Datenbasis Hinweis „unsicher“. Den Zuschlag leeren, sobald
  die Datenbasis selbst eine Saison enthält (sonst doppelt). Spalten `saison_zuschlag_usd`, `saison_von`, `saison_bis`
  (Migration `023_ki_prognose.sql`).

## Fehlermeldungen

| Meldung | Ursache |
|---|---|
| „Das ist ein normaler API-Schlüssel …“ | `sk-ant-api…` eingetragen – Admin-Schlüssel nötig |
| „Anthropic lehnt den Admin-Schlüssel ab …“ | HTTP 401: Schlüssel ungültig oder gelöscht |
| „Kein Zugriff auf die Verbrauchsdaten … nur für Organisationen …“ | HTTP 403 |
| „Anthropic meldet zu viele Anfragen …“ | HTTP 429 – später erneut abrufen |

## Fall 07.12.2026: Guthaben im Portal höher als bei Anthropic

Portal 19,92 $, Anthropic 19,84 $; die Console zeigte für den 06.12. rund 34.400 und für den 07.12. rund 21.600 Tokens,
das Portal nur den 06.12. Ursache: Der Abruf fragte nur Tagesbuckets ab, und den laufenden Tag liefert Anthropic so erst
am Folgetag. Behoben mit den Stunden- und Minutenbuckets für heute (siehe Datenquelle).

## Technik

- Server: `server/src/lib/kiverbrauch.ts`, `server/src/lib/kiverbrauch-logik.ts`, `server/src/routes/kiverbrauch.ts`
  (`GET /api/kiverbrauch/:modul?von&bis`, `PUT /api/kiverbrauch/:modul/zugang`, `POST /api/kiverbrauch/:modul/abrufen`),
  Job in `server/src/jobs-kern.ts`, Migration `server/migrations/021_ki_verbrauch.sql`.
- Module: Rechte und Funktion in `modules/<modul>/server/…`, `kiAbrufAktiv` am `ServerModule`, Kapitel in
  `modules/<modul>/web/index.ts` mit `claudeVerbrauch('<modul>', '<modul>.kiverbrauch.abruf')`.
- Oberfläche: `web/src/pages/einstellungen/ClaudeVerbrauch.tsx`, Zeiträume in `claudeZeitraum.ts`.
- Test: `server/test/kiverbrauch.test.ts` (Logik ohne Datenbank; Zugang, Abruf mit Attrappe der Admin-API, Rechte, Schalter).
