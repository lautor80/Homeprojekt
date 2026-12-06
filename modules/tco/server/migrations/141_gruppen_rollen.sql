-- Rolle in Mitgliedergruppen (z. B. Mannschaftsführer, Kassenwart) nur noch aus einer Werteliste statt Freitext:
-- Tippfehler würden sonst Rechte (Mannschaftsführer → Spielberichte) und Vorstandslisten verfälschen.
create table if not exists tco.gruppen_rollen (
  name       text primary key,
  position   integer not null default 0,
  updated_at timestamptz not null default now()
);
create trigger gruppen_rollen_touch before update on tco.gruppen_rollen for each row execute function core.touch_updated_at();
select core.enable_audit('tco.gruppen_rollen', 'KAL_GRUPPE', 'name', '', 'updated_at');

insert into tco.gruppen_rollen (name, position) values
  ('Mannschaftsführer', 10), ('Mannschaftsführerin', 11), ('Stellv. Mannschaftsführer', 20), ('Stellv. Mannschaftsführerin', 21),
  ('Trainer', 30), ('Trainerin', 31), ('Betreuer', 40), ('Betreuerin', 41),
  ('Präsident', 100), ('Präsidentin', 101), ('Vizepräsident', 110), ('Vizepräsidentin', 111), ('Kassenwart', 120), ('Kassenwartin', 121),
  ('Sportwart', 130), ('Sportwartin', 131), ('Jugendwart', 140), ('Jugendwartin', 141), ('Schriftführer', 150), ('Schriftführerin', 151),
  ('Kassenprüfer', 160), ('Kassenprüferin', 161), ('Beisitzer', 170), ('Beisitzerin', 171)
on conflict (name) do nothing;

-- bisherige Eingaben: leer → keine Rolle, häufige Schreibweisen vereinheitlichen
update tco.kal_gruppe_mitglieder set rolle = null where rolle is not null and trim(rolle) = '';
update tco.kal_gruppe_mitglieder set rolle = 'Mannschaftsführer'
 where lower(regexp_replace(trim(rolle), '\s+', ' ', 'g')) in ('mannschaftsfuehrer', 'mf', 'mannschafts-führer', 'mannschafts führer', 'kapitän', 'kapitaen');
-- Groß-/Kleinschreibung und Leerzeichen an die Werteliste angleichen
update tco.kal_gruppe_mitglieder g set rolle = r.name from tco.gruppen_rollen r
 where g.rolle is not null and g.rolle <> r.name and lower(regexp_replace(trim(g.rolle), '\s+', ' ', 'g')) = lower(r.name);
-- übrige bisherige Werte bleiben gültig: in die Liste aufnehmen (je Schreibweise einmal) und angleichen
insert into tco.gruppen_rollen (name, position)
select min(regexp_replace(trim(rolle), '\s+', ' ', 'g')), 500 from tco.kal_gruppe_mitglieder
 where rolle is not null group by lower(regexp_replace(trim(rolle), '\s+', ' ', 'g'))
on conflict (name) do nothing;
update tco.kal_gruppe_mitglieder g set rolle = r.name from tco.gruppen_rollen r
 where g.rolle is not null and g.rolle <> r.name and lower(regexp_replace(trim(g.rolle), '\s+', ' ', 'g')) = lower(r.name);
