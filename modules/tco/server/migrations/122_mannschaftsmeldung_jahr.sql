-- Mannschaftsmeldung / Anmeldematrix: Für die Mannschaften (Altersklassen) zählt das Alter im Jahr der Saison, nicht das
-- heutige. Jede Abfrage bekommt dazu ihr Altersklassen-Jahr. Bestehende Abfragen: die Jahreszahl aus Saison/Titel
-- („Sommer 2027“ → 2027, „Winter 2026/27“ → 2027), sonst das Jahr nach der Anlage.
alter table tco.mm_abfragen add column if not exists jahr integer;
update tco.mm_abfragen a set jahr = coalesce(
  (select case when m[2] is not null then (left(m[1], 2) || m[2])::int else m[1]::int end
     from regexp_match(a.saison || ' ' || a.titel, '(20\d\d)(?:\s*/\s*(?:20)?(\d\d))?') as m),
  extract(year from a.created_at)::int + 1)
 where jahr is null;
alter table tco.mm_abfragen alter column jahr set not null;
