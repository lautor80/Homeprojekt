# Oberfläche

**Anlagen:** überall dieselbe Darstellung wie beim Umlaufbeschluss – Rahmen „Anlagen (n)“, Ablagefläche per Drag & Drop/Klick/Strg+V, „Link verknüpfen“, Paperless-Hinweis (`@core/components/AnlagenRahmen`, Regeln in [anlagen.md](anlagen.md)).

React + **UI5 Web Components** (SAP Horizon, Open Source), Shell mit Seitennavigation, Startseite mit Kacheln, Suche und persönlicher Einstellung „Navigation“ (siehe [startseite-navigation-suche.md](startseite-navigation-suche.md))

**Knöpfe im Seitenkopf (AppPage):** Bei wenig Platz wandern Knöpfe ins „…“-Menü. Die Hauptaktion (hervorgehobener Knopf, `design="Emphasized"`, z. B. „Anlegen“) und „Importieren“ bleiben immer sichtbar – gefunden vom Ablauf-Test „Benutzer anlegen“ (08.12.2026), bei dem „Anlegen“ in der Benutzerverwaltung am Laptop im Menü verschwand.

**CSS-Klassen gehören einer Datei:** Alle CSS-Dateien gelten im ganzen Portal, sobald ihre App einmal geladen war. Ein neuer Baustein wählt deshalb einen eigenen Block-Namen (`.portal-<kürzel>`, Teile `__teil`, Varianten `--art`) und gestaltet keine Klasse, die schon eine andere Datei gestaltet. Anpassen in einer anderen Datei nur eingeschränkt: als Nachfahre (`.portal-meins .portal-rt`) oder zusammen mit der eigenen Klasse bzw. `:has(…)`. Anlass (22.12.2026): Die Route zum Spielort im Vereinskalender nutzte `.portal-rt__karte` mit `line-height: 0` – derselbe Name wie die Kartenansicht aller Tabellen auf Handy und Tablet (`ResponsiveTable`). Nach einem Besuch im Vereinskalender lagen in allen Apps die Texte der Karten übereinander. Der Prüftest `server/test/css_klassen.test.ts` verhindert das jetzt. Die Route heißt `.portal-route`, das Vereinshandbuch `.portal-vhb` (vorher gleich wie das Anwenderhandbuch, `.portal-hb`).
