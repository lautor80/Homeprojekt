-- Rechnungen ohne Hallenbuchung → „Aus Spielbericht“: verrechnete Spieltage merken, damit sie nicht erneut angeboten werden.
alter table tco.sb_spieltage
  add column if not exists verrechnet_am  timestamptz,
  add column if not exists verrechnet_von text;

-- Die bis zur Einführung (Spieltage bis 06.12.2026) aus Spielberichten der Winterhallenrunde 2026/27 erstellten
-- Rechnungen sind bereits gebucht – diese Spieltage gelten als verrechnet.
update tco.sb_spieltage s set verrechnet_am = now(), verrechnet_von = 'Übernahme (Migration 149)'
 where s.verrechnet_am is null and s.datum between date '2026-10-01' and date '2026-12-06'
   and exists (select 1 from tco.sb_berichte b where b.spieltag_id = s.id);
