-- Medenspiele im Vereinskalender: eigene Mannschaft (Konkurrenz + Nummer), Verein und Saison aus nuLiga merken.
-- An- und abmelden dürfen sich nur Mitglieder, die auf der Meldeliste des Vereins für diese Mannschaft stehen.
-- Bestehende Termine bekommen die Angaben beim nächsten Lauf „Medenspiele aus nuLiga übernehmen“.
alter table tco.kal_events
  add column if not exists nuliga_konkurrenz text,
  add column if not exists nuliga_nr         integer,
  add column if not exists nuliga_verein     text,
  add column if not exists nuliga_saison     text;
