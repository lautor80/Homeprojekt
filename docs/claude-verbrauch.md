# Claude-Verbrauch je API-Schlüssel

Stand: 2026-12-07 · Ort: Administration → Einstellungen → *Anwendung* → **Claude-Verbrauch**

## Zweck

Das Portal ruft Claude (Anthropic) aus mehreren Anwendungen auf (z. B. Spielbericht lesen bei TC Oberthal, Auftrag aus Beleg
bei Euroflex). Das Kapitel zeigt, wie viele Tokens je API-Schlüssel, je Modell und je Tag verbraucht wurden – getrennt je
Anwendung, damit z. B. der Vorstand des Vereins nur den Verbrauch des Vereins sieht.

## Datenquelle

Usage-API von Anthropic (Admin-API):

- `GET https://api.anthropic.com/v1/organizations/usage_report/messages` mit `bucket_width=1d`,
  `group_by[]=api_key_id`, `group_by[]=model`, seitenweise über `page`/`next_page`.
- `GET https://api.anthropic.com/v1/organizations/api_keys` für die Namen der Schlüssel (seitenweise über `after_id`).
- Anmeldung mit Header `x-api-key: <Admin-Schlüssel>` und `anthropic-version: 2023-06-01`.

Voraussetzung: eine **Organisation** bei Anthropic und ein **Admin-Schlüssel** (`sk-ant-admin…`), den nur Mitglieder mit
Admin-Rolle in der Claude Console anlegen können. Einzelkonten haben keine Admin-API.

Gespeichert wird je Tag (UTC), API-Schlüssel und Modell: Input (ohne Cache), Output, Cache schreiben (5 Minuten + 1 Stunde),
Cache lesen. Ein Abruf ersetzt den abgerufenen Zeitraum vollständig – so wirkt auch eine geänderte Auswahl der Schlüssel.
Verbrauch ohne API-Schlüssel (z. B. Workbench in der Console) erscheint als „ohne API-Schlüssel (Console)“, aber nur, wenn
keine Auswahl eingetragen ist.

## Bedienung

| Bereich | Was |
|---|---|
| Zeitraum | Dieser Monat, Letzter Monat, Letzte 7 Tage, Letzte 30 Tage, Dieses Jahr |
| Kennzahlen | Gesamt, Input, Output, Cache (schreiben + lesen) |
| Tagesbalken | Tokens je Tag im Zeitraum (Tooltip mit genauer Zahl) |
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
- `core.ki_verbrauch` (Schlüssel `modul, tag, api_key_id, modell`): die Zahlen. Beide Tabellen sind Teil der Sicherung.
- Nach außen geht nur der Abruf an `api.anthropic.com`; Inhalte von Nachrichten liefert die Usage-API nicht.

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
  Spalten in `core.ki_zugang` (Migration `022_ki_guthaben.sql`), `PUT /api/kiverbrauch/:modul/guthaben`.
- Beispiel TC Oberthal: Start 20 $ am 06.12.2026, Aufladung bei 5 $ auf 20 $.

## Fehlermeldungen

| Meldung | Ursache |
|---|---|
| „Das ist ein normaler API-Schlüssel …“ | `sk-ant-api…` eingetragen – Admin-Schlüssel nötig |
| „Anthropic lehnt den Admin-Schlüssel ab …“ | HTTP 401: Schlüssel ungültig oder gelöscht |
| „Kein Zugriff auf die Verbrauchsdaten … nur für Organisationen …“ | HTTP 403 |
| „Anthropic meldet zu viele Anfragen …“ | HTTP 429 – später erneut abrufen |

## Technik

- Server: `server/src/lib/kiverbrauch.ts`, `server/src/lib/kiverbrauch-logik.ts`, `server/src/routes/kiverbrauch.ts`
  (`GET /api/kiverbrauch/:modul?von&bis`, `PUT /api/kiverbrauch/:modul/zugang`, `POST /api/kiverbrauch/:modul/abrufen`),
  Job in `server/src/jobs-kern.ts`, Migration `server/migrations/021_ki_verbrauch.sql`.
- Module: Rechte und Funktion in `modules/<modul>/server/…`, `kiAbrufAktiv` am `ServerModule`, Kapitel in
  `modules/<modul>/web/index.ts` mit `claudeVerbrauch('<modul>', '<modul>.kiverbrauch.abruf')`.
- Oberfläche: `web/src/pages/einstellungen/ClaudeVerbrauch.tsx`, Zeiträume in `claudeZeitraum.ts`.
- Test: `server/test/kiverbrauch.test.ts` (Logik ohne Datenbank; Zugang, Abruf mit Attrappe der Admin-API, Rechte, Schalter).
