-- Kassensturz korrigieren (21.12.2026, Torsten): Ein gespeicherter (gedruckter) Kassensturz wird nie still überschrieben. Eine Korrektur
-- braucht einen Kommentar, erhöht die Fassung, hält die vorige Fassung unverändert fest und legt in Paperless eine neue Version
-- desselben Dokuments ab.
--  fassung              1 = Original, je Korrektur +1
--  korrektur_grund/_von/_am   Kommentar und wer/wann der letzten Korrektur
--  gebucht              bereits gebuchte Kassendifferenz zum Zeitpunkt der Korrektur (Buchungen mit diesem Protokoll als Beleg);
--                       soll enthält sie, differenz ist der noch zu buchende Rest
alter table tco.fikassensturz add column if not exists fassung int not null default 1;
alter table tco.fikassensturz add column if not exists korrektur_grund text;
alter table tco.fikassensturz add column if not exists korrigiert_von text;
alter table tco.fikassensturz add column if not exists korrigiert_am timestamp;
alter table tco.fikassensturz add column if not exists gebucht numeric(12, 2) not null default 0;

create table if not exists tco.fikassensturz_fassung (
  kassensturz_id  int not null references tco.fikassensturz (id) on delete cascade,
  fassung         int not null,
  soll            numeric(12, 2) not null,
  gezaehlt        numeric(12, 2) not null,
  differenz       numeric(12, 2) not null,
  gebucht         numeric(12, 2) not null default 0,
  stueckelung     jsonb,
  bemerkung       text,
  gezaehlt_von    text not null,
  zeuge           text,
  erfasst_von     text not null,
  erfasst_am      timestamp not null,
  korrektur_grund text,
  primary key (kassensturz_id, fassung)
);
