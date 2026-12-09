-- Hallenrechnungen, die durch Gutschein bzw. Zehnerkarte auf 0 € ausgeglichen sind, gelten mit dem Versand als bezahlt
-- (halle/daten.ts, durchGuthabenAusgeglichen). Bestand: bereits versendete solche Rechnungen ohne Zahlung nachziehen –
-- bezahlt am Tag des Versands.
update tco.rgkopf k
   set status = '4', bezahlt = coalesce(k.versendet, current_date)
 where k.status = '3'
   and abs(coalesce(k.betrag, 0)) < 0.005
   and exists (select 1 from tco.gs_bewegungen b where b.rgnr_txt = k.rgnr_txt)
   and not exists (select 1 from tco.rgtz t where t.rgnr_txt = k.rgnr_txt)
   and not exists (select 1 from tco.fibuchungen f where f.rgnr_txt = k.rgnr_txt);
