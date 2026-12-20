-- Gaszähler in m³, Gaspreise in ct/kWh (20.12.2026, Torsten): Brennwert (kWh/m³) und Zustandszahl je Zähler.
-- kWh = m³ × Brennwert × Zustandszahl (Werte von der Gasrechnung). Ohne beide Werte rechnet das Portal mit dem Zählerstand.
alter table miete.zaehler
  add column brennwert    numeric(8,4),
  add column zustandszahl numeric(8,4);
