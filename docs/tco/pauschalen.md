# Übungsleiter- und Ehrenamtspauschale

Seit 22.12.2026. App unter **Finanzen → Übungsleiter- und Ehrenamtspauschale** (`/tco/pauschalen`), Rechte
`tco.pauschalen:display` (ansehen) und `tco.pauschalen:edit` (Auszahlungen, Erklärungen, Freibeträge).

## Fachlich

- § 3 Nr. 26 EStG (Übungsleiter) und § 3 Nr. 26a EStG (Ehrenamt): steuer- und beitragsfrei bis zum Freibetrag je Person und
  Kalenderjahr, für alle Auftraggeber zusammen, nach dem Tag der Zahlung (Zuflussprinzip). Seit 2026: 3.300 € / 960 €
  (vorher 3.000 € / 840 €).
- Gezählt werden bezahlte Zeitnachweise Jugendtraining (`tco.jt_doku.bezahlt_am`, Betrag `bezahlt_betrag`, sonst `betrag`) als
  Übungsleiterpauschale und von Hand erfasste Auszahlungen (`tco.pauschale_zahlung`).
- Erklärung der Person (`tco.pauschale_erklaerung`): anderswo genutzter Betrag mindert den verfügbaren Freibetrag.
- Stand: ab 80 % „bald erreicht“, darüber „überschritten“ mit dem pflichtigen Betrag.
- Arbeitsvorrat Kassenwart (laufendes Jahr): überschritten (rot), bald erreicht (gelb), Erklärung fehlt (Hinweis).
- Freibeträge je Jahr in `tco.pauschale_grenze`; ohne Eintrag gilt das letzte frühere Jahr.

## Technik

Migration `246_pauschalen.sql`, Server `modules/tco/server/pauschalen/` (Regeln, Daten, Routen), Oberfläche
`modules/tco/web/pauschalen/Pauschalen.tsx`, Test `server/test/tco_pauschalen.test.ts`, Handbuch `pauschalen.md`.
Änderungsbelege: `PAUSCHALE_ZAHLUNG`, `PAUSCHALE_ERKLAERUNG`, `PAUSCHALE_GRENZE`.

Ausbau: Auszahlungen aus der geplanten Überweisungsfreigabe zählen automatisch mit.
