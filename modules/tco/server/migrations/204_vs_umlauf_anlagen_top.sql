-- Umlaufbeschlüsse im Protokoll (15.12.2026): Die Anlagen eines Umlaufs (= Anlagen seines Themas ohne die der Aufgaben) gehören
-- inhaltlich zum Beschluss und stehen künftig als Anlagen am TOP „Umlaufbeschlüsse seit der letzten Sitzung“
-- (umlauf.ts → umlaeufeUebertragen). Nachtrag für schon übertragene Umläufe: fehlende Anlagen übernehmen
-- (Datei in Paperless nur als Verknüpfung, noch nicht abgelegte mit Inhalt, Links als Link; doppelte nicht noch einmal).
insert into tco.vs_anlagen (sitzung_id, top_id, dateiname, mime, groesse, inhalt, url, paperless_id, immich_id, art, erstellt_von)
select u.sitzung_id, e.top_id, a.dateiname, a.mime, a.groesse,
       case when a.url is null and a.paperless_id is null and a.immich_id is null then a.inhalt end,
       a.url, a.paperless_id, a.immich_id, case when a.art = 'BILD' then 'BILD' end, coalesce(a.erstellt_von, 'Umlaufbeschluss')
  from tco.vs_umlauf u
  join tco.vs_eintraege e on e.id = u.eintrag_id
  join tco.vs_themen_anlagen a on a.thema_id = u.thema_id and a.schritt_id is null
 where u.sitzung_id is not null
   and not exists (select 1 from tco.vs_anlagen x
                    where x.top_id = e.top_id and x.dateiname = a.dateiname
                      and (x.url is not distinct from a.url) and (x.paperless_id is not distinct from a.paperless_id));
