# Dichte: kompakt mit Maus, groß mit Finger

**Stand:** 08.12.2026

Das Portal wählt die Dichte der Oberfläche (Fiori „Content Density“) nach dem Gerät:

| Gerät | Hauptzeiger | Dichte |
|---|---|---|
| Rechner, Laptop | Maus / Touchpad | **kompakt** – Felder, Knöpfe, Menüeinträge und Tabellenzeilen (32 statt 44 px) niedriger |
| Handy, Tablet | Finger | **Touch** – große Bedienelemente wie bisher |

Wechselt ein Gerät den Hauptzeiger (Tablet mit angesteckter Tastatur und Touchpad), zieht die Dichte ohne Neuladen mit.

## Technik

- `web/src/dichte.ts` setzt beim Start (vor dem ersten Zeichnen, aus `main.tsx`) das Attribut `data-ui5-compact-size` am
  `<body>`, wenn `(pointer: fine) and (hover: hover)` gilt. Daran hängen die UI5 Web Components und die Tabellen
  (AnalyticalTable). Zusätzlich steht `data-portal-dichte="kompakt|touch"` am `<html>` für eigenes CSS.
- Tabellen mit fester Zeilenhöhe (`rowHeight={…}`, z. B. mehrzeilige Zellen) behalten diese Höhe.
- Browser-Test: `e2e/tests/dichte.spec.ts` (1440 px mit Maus → kompakt; Pixel 7 → Touch).
