-- Issue 666: Das in Paperless abgelegte Protokoll einer Sitzung bzw. Versammlung erscheint als Verknüpfung in den Anlagen
-- der Sitzung (art = 'PROTOKOLL', je Sitzung höchstens eine). Erneutes Ablegen lädt eine neue Version desselben
-- Paperless-Dokuments hoch – die Verknüpfung bleibt, Öffnen zeigt die jüngste Version, ältere sind aufklappbar.
-- Die Verknüpfung pflegt die Ablage selbst; im Portal lässt sie sich nicht löschen und zählt nicht zur Größengrenze.
alter table tco.vs_anlagen add column if not exists art text;
alter table tco.vs_anlagen drop constraint if exists vs_anlagen_art_ck;
alter table tco.vs_anlagen add constraint vs_anlagen_art_ck check (art is null or art = 'PROTOKOLL');
create unique index if not exists vs_anlagen_protokoll_uq on tco.vs_anlagen (sitzung_id) where art = 'PROTOKOLL';

-- bereits abgelegte Protokolle nachtragen
insert into tco.vs_anlagen (sitzung_id, top_id, dateiname, mime, groesse, paperless_id, art, erstellt_von, erstellt_am)
select s.id, null,
       'Protokoll ' || case when s.reihe = 'GV' then 'GV ' || s.jahr || case when s.lfd > 1 then '/' || s.lfd else '' end
                            else 'VS ' || s.jahr || '/' || lpad(s.lfd::text, 2, '0') end || '.pdf',
       'application/pdf', 0, s.paperless_id, 'PROTOKOLL', 'system', coalesce(s.paperless_am, now())
  from tco.vs_sitzungen s
 where s.paperless_id is not null
   and not exists (select 1 from tco.vs_anlagen a where a.sitzung_id = s.id and a.art = 'PROTOKOLL');
