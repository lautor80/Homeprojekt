-- Beschlüsse, Aufgaben und Infos: wer hat erfasst bzw. zuletzt geändert und wann.
-- Bestand: aus den Änderungsbelegen (Anlage = erster Beleg „I“, Änderung = letzter Beleg „U“), Name wie im Portal angezeigt.
alter table tco.vs_eintraege add column if not exists erstellt_am timestamptz;
alter table tco.vs_eintraege add column if not exists erstellt_von text;
alter table tco.vs_eintraege add column if not exists geaendert_am timestamptz;
alter table tco.vs_eintraege add column if not exists geaendert_von text;

update tco.vs_eintraege x set erstellt_am = h.changed_at, erstellt_von = h.name
  from (select distinct on (c.object_key) c.object_key, c.changed_at, coalesce(u.display_name, c.username) as name
          from core.change_header c left join core.users u on lower(u.username) = lower(c.username)
         where c.table_name = 'tco.vs_eintraege' and c.change_ind = 'I'
         order by c.object_key, c.changed_at, c.id) h
 where h.object_key = x.top_id || '/' || x.id and x.erstellt_am is null;

-- letzte inhaltliche Änderung (nicht nur Reihenfolge, Abhaken oder digitale Stimmen)
update tco.vs_eintraege x set geaendert_am = h.changed_at, geaendert_von = h.name
  from (select distinct on (c.object_key) c.object_key, c.changed_at, coalesce(u.display_name, c.username) as name
          from core.change_header c left join core.users u on lower(u.username) = lower(c.username)
         where c.table_name = 'tco.vs_eintraege' and c.change_ind = 'U'
           and exists (select 1 from core.change_item i where i.header_id = c.id and i.field in ('text', 'verantwortlich', 'faellig', 'art', 'folie'))
         order by c.object_key, c.changed_at desc, c.id desc) h
 where h.object_key = x.top_id || '/' || x.id and x.geaendert_am is null;

-- ohne Beleg (sehr alte Einträge): Anlage der Sitzung
update tco.vs_eintraege x set erstellt_am = coalesce(s.erstellt_am, now()), erstellt_von = coalesce(x.erstellt_von, s.erstellt_von)
  from tco.vs_tops t join tco.vs_sitzungen s on s.id = t.sitzung_id
 where t.id = x.top_id and x.erstellt_am is null;

alter table tco.vs_eintraege alter column erstellt_am set default now();
alter table tco.vs_eintraege alter column erstellt_am set not null;
-- die neuen Felder selbst nicht noch einmal als Änderung protokollieren
select core.enable_audit('tco.vs_eintraege', 'VS_SITZUNG', 'top_id,id', '', 'erstellt_am,erstellt_von,geaendert_am,geaendert_von');
