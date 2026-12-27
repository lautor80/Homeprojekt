-- Vorkasse für Hallenbuchungen erweitert (27.12.2026, Einstellungen → Finanzen → Online-Zahlung):
--  1. „Vorkasse für alle“: in einem Zeitraum zahlen alle Buchenden (auch Mitglieder) gleich online – maßgeblich ist der Tag,
--     an dem gebucht wird. Beide Felder leer = aus; nur „von“ = ohne Ende.
--  2. „Als Option anbieten“: wer keine Vorkasse leisten muss, kann die Stunde beim Buchen freiwillig gleich online bezahlen
--     statt auf Rechnung. Die Vorkasse merkt sich, dass sie freiwillig war.
alter table tco.oz_cfg add column if not exists vorkasse_alle_von date;
alter table tco.oz_cfg add column if not exists vorkasse_alle_bis date;
alter table tco.oz_cfg add column if not exists vorkasse_wahl boolean not null default false;
alter table tco.oz_cfg drop constraint if exists oz_cfg_vorkasse_alle_check;
alter table tco.oz_cfg add constraint oz_cfg_vorkasse_alle_check check (vorkasse_alle_von is null or vorkasse_alle_bis is null or vorkasse_alle_bis >= vorkasse_alle_von);

alter table tco.platz_vorkasse add column if not exists freiwillig boolean not null default false;
