-- Club-Tour: mehr Coaches (25.12.2026, Wunsch Torsten). Aus den drei Trainern werden zehn Coaches; welche es gibt und wer
-- sie wählen darf, prüft der Server (COACHES in modules/tco/web/tennis/tour/regeln.ts). Die bisherigen Kennungen
-- technik, koerper und kopf bleiben gültig – wer einen Trainer gewählt hat, behält ihn samt Sperrfrist.
alter table tco.tour_spieler drop constraint if exists tour_spieler_trainer_check;
alter table tco.tour_spieler add constraint tour_spieler_trainer_check check (trainer ~ '^[a-z]{1,20}$');
