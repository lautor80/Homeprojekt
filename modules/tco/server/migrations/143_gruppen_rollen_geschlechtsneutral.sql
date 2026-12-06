-- Rollen in Mitgliedergruppen geschlechtsneutral: statt „Mannschaftsführer“ und „Mannschaftsführerin“ nur noch
-- „MannschaftsführerIn“ usw. Die Dopplung führte zu falschen Zuordnungen (z. B. Spielerinnen als „Mannschaftsführer“)
-- und zu Fehlern in Folgeprozessen. Zuordnungen beider Formen werden auf die neue Form umgestellt, die alten Werte
-- entfallen. Wiederholbar: was schon zusammengeführt ist, bleibt unverändert.
create temporary table rollen_neutral (alt_m text, alt_w text, neu text, position integer) on commit drop;
insert into rollen_neutral values
  ('Mannschaftsführer', 'Mannschaftsführerin', 'MannschaftsführerIn', 10),
  ('Stellv. Mannschaftsführer', 'Stellv. Mannschaftsführerin', 'Stellv. MannschaftsführerIn', 20),
  ('Trainer', 'Trainerin', 'TrainerIn', 30),
  ('Betreuer', 'Betreuerin', 'BetreuerIn', 40),
  ('Präsident', 'Präsidentin', 'PräsidentIn', 100),
  ('Vizepräsident', 'Vizepräsidentin', 'VizepräsidentIn', 110),
  ('Kassenwart', 'Kassenwartin', 'KassenwartIn', 120),
  ('Sportwart', 'Sportwartin', 'SportwartIn', 130),
  ('Jugendwart', 'Jugendwartin', 'JugendwartIn', 140),
  ('Schriftführer', 'Schriftführerin', 'SchriftführerIn', 150),
  ('Kassenprüfer', 'Kassenprüferin', 'KassenprüferIn', 160),
  ('Beisitzer', 'Beisitzerin', 'BeisitzerIn', 170);

-- neue Form anlegen (Position der bisherigen männlichen Form)
insert into tco.gruppen_rollen (name, position)
select neu, position from rollen_neutral
on conflict (name) do update set position = excluded.position;

-- Zuordnungen beider Formen (jede Schreibweise) auf die neue Form
update tco.kal_gruppe_mitglieder g set rolle = r.neu
  from rollen_neutral r
 where g.rolle is not null and g.rolle <> r.neu
   and lower(regexp_replace(trim(g.rolle), '\s+', ' ', 'g')) in (lower(r.alt_m), lower(r.alt_w));

-- alte Formen aus der Werteliste entfernen
delete from tco.gruppen_rollen gr
 using rollen_neutral r
 where gr.name <> r.neu and lower(gr.name) in (lower(r.alt_m), lower(r.alt_w));
