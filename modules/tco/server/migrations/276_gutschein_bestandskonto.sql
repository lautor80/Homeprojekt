-- Gutscheine und Zehnerkarten auf einem Bestandskonto (27.12.2026, Torsten: über 1360 bis zur Nutzung der Stunden).
-- Eine Rechnung, die durch Guthaben auf 0 € kommt, bekommt keine Zahlung – das Guthaben wird deshalb mit dem Versand vom
-- Bestandskonto auf den Erlös umgebucht (gutschein/umbuchung.ts). null = nichts umzubuchen (Gutschein auf einem Erlöskonto),
-- 'OFFEN' = Umbuchung steht noch aus (Konto gesperrt, Periode geschlossen – der Job „Online-Zahlungen prüfen“ holt sie nach),
-- sonst die interne Nummer des FI-Belegs.
alter table tco.rgkopf add column if not exists gs_umbuchung text;
