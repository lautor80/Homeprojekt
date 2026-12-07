-- Vereinskalender → „nuLiga-Vereine“: interne nuLiga-Nummern (club=…) der Vereine, deren Spielpläne der Job
-- „tco.kalender.nuliga“ liest (Komma-Liste). 223 = TC Oberthal, 42232 = SG Altenkessel/Oberthal (VNr 835).
alter table tco.verein add column if not exists nuliga_vereine text not null default '223';
update tco.verein set nuliga_vereine = '223, 42232' where id = 1 and nuliga_vereine = '223';
