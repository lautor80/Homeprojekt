-- Spielberichte: Mannschaftsgröße aus der nuLiga-Mannschaftsmeldung (4er/6er) je Spieltag – Vorgabe für neue Spielberichte
alter table tco.sb_spieltage add column if not exists format text check (format in ('4er', '6er'));
