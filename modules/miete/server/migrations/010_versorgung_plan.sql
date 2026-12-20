-- Geplanter Jahresverbrauch je Versorgungsvertrag (20.12.2026, Torsten): Angabe beim Abschluss, Grundlage des Abschlags.
-- Vergleich Plan gegen Ist (letzte 12 Monate, Hochrechnung) auf der Seite Versorgungsverträge.
alter table miete.versorgung add column verbrauch_plan numeric(12,3);
