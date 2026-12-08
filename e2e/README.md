# Browser-Tests

Rauchtest des Portals im Browser (Playwright, Chromium): Anmeldung über die Oberfläche, gepackte Auslieferung und das
Öffnen **jeder festen Seite** mit leerer Datenbank. Die Seiten liest der Test aus dem Quelltext (`tests/pfade.ts`) –
eine neue App ist ohne Zutun dabei.

**Ablauf-Tests** (`tests/ablaeufe.spec.ts`) klicken Abläufe von Anfang bis Ende durch, mit mehreren Benutzern in
getrennten Browsern: Benutzer anlegen → erste Anmeldung mit Kennwortwechsel; Zwei-Faktor-Anmeldung einrichten → Anmeldung
mit App-Code und Notfallcode → Zurücksetzen durch den Administrator. Neue Abläufe gehören dorthin.

**Gemeinsame Hilfen** stehen in `tests/hilfen.ts` (Administrator, Einrichtung, Anmeldung, „Seite fertig“, Eingabe in
UI5-Felder) – neue Tests nutzen sie statt eigener Kopien.

Eigenes Paket mit eigener `package.json`, damit das Lockfile des Portals unberührt bleibt. In der CI läuft der Job
**browser** (`.github/workflows/ci.yml`): Portal bauen, gegen eine leere Postgres-Datenbank starten, Tests ausführen.
Schlägt er fehl, hängt am Lauf der Bericht `browser-bericht` (Bildschirmfotos, Ablauf) und das Protokoll des Portals.

Lokal gegen ein laufendes Portal mit **leerer Test-Datenbank** (der Test legt Verein und Administrator an):

```bash
cd e2e
npm install
npx playwright install chromium
PORTAL_URL=http://localhost:8080 npx playwright test
```

Nicht gegen die echte Installation richten.
