# Gepackte Auslieferung und Zwischenspeicher (Prüfung 07.12.2026)

**Oberfläche und API-Antworten gehen gepackt an den Browser** (`server/src/kompression.ts`, ohne zusätzliche Abhängigkeit): Die Dateien der Oberfläche unter `/assets` werden beim Bauen vorab gepackt (`scripts/komprimieren.mjs`, läuft in `npm run build:web`: `.br` und `.gz` neben jeder Textdatei ab 1 KB) und fertig ausgeliefert – Brotli, sonst gzip, sonst das Original; JSON- und Textantworten der API ab 1 KB packt der Server beim Senden (Brotli Stufe 4 bzw. gzip), PDFs, Bilder und Downloads bleiben unverändert. Vorher kam die Oberfläche (über 5 MB JavaScript) ungepackt an, ebenso z. B. der Arbeitsvorrat (45 KB je Abruf).

**Fehler behoben – Zwischenspeicher:** Die Kopfzeilen aus `setHeaders` wurden von der Vorgabe des Plugins („public, max-age=0“) überschrieben; Dateien mit Prüfsumme im Namen wurden deshalb bei jedem Aufruf neu angefragt und `index.html` trug nicht „no-cache“ (`cacheControl: false` in `server/src/app.ts`). Jetzt: `/assets/*` ein Jahr `immutable`, `index.html` nie aus dem Zwischenspeicher.

**Arbeitsvorrat:** Abfrage im Takt nur noch im sichtbaren Fenster. Notschalter: Umgebungsvariable `KOMPRESSION=false` und Neustart. Tests `server/test/kompression.test.ts`, `server/test/auslieferung_api.test.ts`.
