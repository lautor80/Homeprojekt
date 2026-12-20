-- Hallenabrechnung „Aus Spielbericht“: Spieltag gilt als abgerechnet, sobald irgendeine Rechnungsposition zu ihm gehört
-- (Übernahme im Dialog oder über die Kontrolle Winterhallenrunde erkannt). Die Rechnungen werden im Spielbericht vermerkt.
alter table tco.sb_spieltage add column if not exists verrechnet_rgnr text[];

-- bisher über den Dialog verrechnete Spieltage: Rechnungen aus der Verknüpfung nachtragen
update tco.sb_spieltage s set verrechnet_rgnr = v.rgnr
  from (select spieltag_id, array_agg(distinct rgnr_txt order by rgnr_txt) as rgnr
          from tco.sb_verrechnung where stand = 'A' and rgnr_txt is not null group by spieltag_id) v
 where v.spieltag_id = s.id and s.verrechnet_rgnr is null;
