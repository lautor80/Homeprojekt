-- Abo für den Rest der Saison (Abo-Saison, Freigabe in der laufenden Saison): fester Betrag, einmalige Abrechnung.
-- Bisher entstand dabei ein „Abo mit Einzelabrechnung“ (status_abw = '1'): jeder Termin wurde einzeln nach dem Termin
-- abgerechnet und das Mitglied konnte einzelne Termine selbst stornieren – der zugesagte Restpreis war nicht fest.
-- Neu: tco.bookings_ch.festpreis = fester Betrag der ganzen Serie (Summe der Einzelpreise der Termine bei der Freigabe);
-- die Hallenabrechnung rechnet die Serie in EINER Position zu diesem Betrag ab (wie jedes Abo).
alter table tco.bookings_ch add column if not exists festpreis numeric(15,2);

-- Bestand: unterjährig freigegebene Abos der Abo-Saison umstellen, soweit noch unberührt – kein Termin abgerechnet oder
-- als irrelevant gekennzeichnet, keiner storniert, jeder Termin mit Preis. Der Betrag bleibt derselbe (Summe der Termine).
-- Bereits teilweise abgerechnete oder stornierte Serien bleiben bei der Einzelabrechnung (sonst würde doppelt bzw. zu viel
-- berechnet); das Selbst-Storno ist für alle Abos der Abo-Saison im Programm gesperrt.
update tco.bookings_ch c
   set festpreis = x.summe, status_abw = null
  from (select b.bid, sum(b.preis) as summe
          from tco.bookings b
         -- unterjährig = Freigabe nach dem Saisonbeginn (wie platz/abowunsch.ts: „heute > Saisonbeginn“)
         where exists (select 1 from tco.abo_wunsch w join tco.abo_saison s on s.id = w.saison_id
                        where w.abo_bid = b.bid and w.status = 'FREIGEGEBEN'
                          and (w.entschieden at time zone 'Europe/Berlin')::date > s.von)
         group by b.bid
        having bool_and(b.status = '3') and bool_and(coalesce(b.assigned, '') = '')
           and bool_and(b.preis is not null) and sum(b.preis) > 0) x
 where c.bid = x.bid and c.status_abw = '1' and c.festpreis is null;
