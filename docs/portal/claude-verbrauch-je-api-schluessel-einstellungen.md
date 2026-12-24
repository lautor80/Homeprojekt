# Claude-Verbrauch je API-Schlüssel (Einstellungen)

Administration → Einstellungen → *Anwendung* → **Claude-Verbrauch** zeigt die bei Anthropic verbrauchten Tokens je
API-Schlüssel, je Modell und je Tag – **für jede Anwendung getrennt** (TC Oberthal, Euroflex, Vermietung): eigener
Admin-Schlüssel, eigene Auswahl der API-Schlüssel, eigene Daten, eigene Rechte. Ausführlich: `docs/claude-verbrauch.md`.

- **Einrichten:** In der Claude Console (Organisation, Admin-Rolle) unter *Settings → Admin Keys* einen Admin-Schlüssel
  (`sk-ant-admin…`) anlegen und im Kapitel unter „Zugang zu Anthropic“ eintragen. Normale API-Schlüssel (`sk-ant-api…`)
  werden abgelehnt – die Usage-API gibt es nur mit Admin-Schlüssel und nur für Organisationen. Optional „Nur diese
  API-Schlüssel“ (Name oder Id, durch Komma): Nutzen mehrere Anwendungen dieselbe Organisation, zählt so jede nur ihre Schlüssel.
- **Anzeige:** Zeitraum (dieser/letzter Monat, 7/30 Tage, Jahr; Tage in UTC wie bei Anthropic), Kennzahlen Gesamt/Input/
  Output/Cache, Tagesbalken, Tabellen je API-Schlüssel und je Modell. **Jetzt abrufen** holt die letzten 62 Tage (beim Jahr 366).
  Der **heutige Tag zählt mit**: Anthropic liefert Tageswerte erst am Folgetag, darum kommt heute aus Stunden- und
  Minutenwerten (bis zur letzten vollen Minute, Verbrauch erscheint bei Anthropic mit etwa 30 Minuten Verzögerung).
- **Kosten und Guthaben:** Kennzahl *Kosten* und Spalte *Kosten* je API-Schlüssel und Modell in USD zu **Listenpreisen** der
  Claude API (Tabelle `PREISE` in `kiverbrauch-logik.ts`; Cache-Schreiben zum 5-Minuten-Preis, Modelle ohne Preis mit „*“ und
  Hinweis, nicht in den Kosten). Panel **Guthaben**: Startdatum und Startguthaben sowie die **automatische Aufladung** („wenn das
  Guthaben … erreicht, auffüllen auf …“, wie in der Claude Console unter Billing) eintragen – das Portal schätzt daraus das
  Guthaben (Kennzahl *Guthaben (geschätzt)*: Start − Kosten ab dem Startdatum, aufgefüllt sobald die Schwelle erreicht ist;
  unabhängig vom gewählten Zeitraum). Die Admin-API liefert kein Guthaben; Steuern, Gutschriften und manuelle Aufladungen fehlen
  – bei Abweichung Start neu setzen. `PUT /api/kiverbrauch/:modul/guthaben` (Recht `:edit`, Änderungsbeleg), Migration `022_ki_guthaben.sql`.
- **Prognose:** Kachel *Reicht bis* (bzw. *Nächste Aufladung*) und Satz im Panel Guthaben – Kosten seit dem Start ÷ Tage seit
  dem Start, mit jedem Abruf neu gerechnet; optional Saisonzuschlag ($ je Woche, Monat von–bis, z. B. Spielberichte Mai–Oktober).
  Unter 14 Tagen Datenbasis als „unsicher“ gekennzeichnet. Migration `023_ki_prognose.sql`.
- **OpenAI:** Panel „Zugang zu OpenAI“ mit eigenem Admin-Schlüssel (`sk-admin-…`). Das Portal nutzt OpenAI nicht selbst, wohl aber
  n8n beim Auslesen der Belege in Paperless. Abgeholt werden die von OpenAI berechneten Kosten; das Kapitel zeigt beide
  Anbieter getrennt, das Diagramm gestapelt. Eigenes Panel „Guthaben bei OpenAI“ (Start,
  Aufladung, Prognose). Kosten von Schlüsseln außerhalb der Auswahl meldet das Kapitel als „Nicht mitgezählt“.
  Migrationen `040_ki_openai.sql`, `041_ki_openai_guthaben.sql`.
- **Karte auf der Startseite** (TC Oberthal): „KI-Verbrauch“ steht als größere Karte direkt hinter der Kachel *Einstellungen* und öffnet
  mit einem Klick das Kapitel (`/admin/einstellungen?kapitel=tco.claude`). Claude und OpenAI stehen nebeneinander, je mit
  **Restguthaben in Euro** („übrig von …“ = Startguthaben plus Aufladungen), Balken für den verbrauchten Anteil und **Reichweite**
  „reicht bis …“ = errechneter Termin der nächsten Aufladung bzw. „Guthaben leer“ (rot unter 30 Tagen). Ohne Startguthaben stehen die
  Kosten der letzten 30 Tage da. Darunter ein Diagramm mit den Kosten je Tag der letzten 30 Tage, gestapelt nach Anbieter. Umgerechnet mit dem festen Kurs aus dem Panel Guthaben („Kachel auf der Startseite: 1 $ in €“,
  leer = Vorgabe 0,87; Migration `034_ki_eurkurs.sql`). Sichtbar mit `tco.kiverbrauch:display`, per Stern als Favorit anpinnbar.
  Technisch eine *Zusatzkachel* (`WebModule.startKacheln` mit `karte`, `ZusatzTile` in `web/src/components/Tile.tsx`).
- **Täglicher Abruf:** Job `core.kiverbrauch.abruf` (Administration → System → Jobs, täglich 04:47) holt für jede Anwendung
  mit Admin-Schlüssel die letzten 7 Tage. Fehler stehen im Lauf und im Kapitel („Letzter Abruf fehlgeschlagen“).
- **Rechte je Anwendung** (Bereich „Einstellungen“, App „Claude-Verbrauch“): `<modul>.kiverbrauch:display` (ansehen),
  `<modul>.kiverbrauch:edit` (Zugang pflegen, abrufen) – z. B. `tco.kiverbrauch:display`, `transport.kiverbrauch:edit`.
- **Ein-/ausschalten** (Administration → Einstellungen → Funktionen): die App „Claude-Verbrauch“ je Anwendung (ganz aus) und
  die Funktion „Täglicher Abruf“ (`<modul>.kiverbrauch.abruf`; aus = nur noch „Jetzt abrufen“).
- **Sicherheit:** Der Admin-Schlüssel verlässt den Server nie (Oberfläche maskiert, Änderungsbeleg „Claude-Verbrauch: Zugang“
  maskiert, Tabellenansicht maskiert). Tabellen `core.ki_zugang`, `core.ki_verbrauch` (Migration `021_ki_verbrauch.sql`).
- **Code:** `server/src/lib/kiverbrauch.ts` (Abruf, Speicherung), `server/src/lib/kiverbrauch-logik.ts` (reine Logik),
  `server/src/routes/kiverbrauch.ts`, `web/src/pages/einstellungen/ClaudeVerbrauch.tsx`; Test `server/test/kiverbrauch.test.ts`.
  Weitere Anwendung anschließen: Rechte und Funktion im Modul anmelden, `kiAbrufAktiv` setzen, Kapitel mit `claudeVerbrauch('<modul>', '<modul>.kiverbrauch.abruf')`.
