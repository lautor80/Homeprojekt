-- Club-Tour: Push „Dein nächster Gegner steht fest“ (modules/tco/server/tour/melden.ts) – je Turnierspiel genau einmal
alter table tco.tour_spiele add column if not exists gegner_gemeldet timestamptz;
comment on column tco.tour_spiele.gegner_gemeldet is 'Zeitpunkt, zu dem beide Seiten als Paarung gemeldet wurden (Push); leer = noch nicht';
-- Paarungen, die beim Einspielen schon feststehen, nicht nachträglich melden
update tco.tour_spiele set gegner_gemeldet = now()
 where (a_spieler is not null or a_cpu is not null) and (b_spieler is not null or b_cpu is not null);
