-- Projekte: Beginn und Ende als genauer Tag (Eingabe TT.MM.JJJJ mit Kalender). Bisher stand je Monat der Erste –
-- das Ende meinte „bis einschließlich dieses Monats“ und wird deshalb auf den letzten Tag des Monats gesetzt.
update tco.hh_projekt
   set ende = (date_trunc('month', ende) + interval '1 month - 1 day')::date
 where extract(day from ende) = 1;
