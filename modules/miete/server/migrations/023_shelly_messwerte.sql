-- Shelly: jeder gelesene Stand mit Uhrzeit (26.12.2026, Torsten: Verbrauch als Diagramm je Tag, Woche, Monat, Jahr).
-- Die Tagesansicht braucht Stunden; miete.shelly_tage (letzter Stand des Tages) bleibt die Grundlage für alles ab einem Tag.
create table miete.shelly_messwerte (
  shelly_id    int not null references miete.shelly(id) on delete cascade,
  zeit         timestamptz not null default now(),
  bezug        numeric(14,3) not null,
  einspeisung  numeric(14,3) not null default 0,
  neustart     boolean not null default false,  -- anderes Gerät oder anderer Kanal: kein Verbrauch zum vorigen Stand
  primary key (shelly_id, zeit)
);
-- alle 15 statt 60 Minuten lesen; ein im Portal geänderter Plan bleibt
update core.jobs set plan = '{"art": "intervall", "minuten": 15}', naechster_lauf = case when naechster_lauf is null then null else now() end
 where id = 'miete.shelly' and plan = '{"art": "intervall", "minuten": 60}'::jsonb;
