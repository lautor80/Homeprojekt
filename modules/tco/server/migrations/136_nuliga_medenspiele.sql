-- Medenspiele aus nuLiga (Job „tco.kalender.nuliga“): Kalendereinträge tragen den nuLiga-Schlüssel (Liga + Spiel-Nr.),
-- die Platzsperren stehen als feste Belegung mit Quelle NULIGA und demselben Schlüssel in tco.platzbelegungen.
alter table tco.kal_events add column if not exists nuliga_id text;
create unique index if not exists kal_events_nuliga_uq on tco.kal_events (nuliga_id) where nuliga_id is not null;
