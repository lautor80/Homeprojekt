-- Club-Tour und Tennissimulator sind eine App (25.12.2026, Wunsch Torsten): Der Simulator ist der Reiter „Training“ der
-- Club-Tour, es gilt nur noch das Recht tco.tour:edit. Das Recht tco.tennis:edit entfällt.

-- Rollen: Wer den Tennissimulator spielen durfte, darf die Club-Tour spielen (dort steckt er jetzt).
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'tco.tour:edit' from core.role_permissions where permission = 'tco.tennis:edit'
on conflict do nothing;
delete from core.role_permissions where permission = 'tco.tennis:edit';

-- API-Schlüssel: Der Simulator war für Schlüssel nie nutzbar (der Stand gehört zu einem angemeldeten Benutzer). Das alte
-- Recht wird nur entfernt – ein Schlüssel bekommt dadurch kein neues Recht.
update core.api_keys set permissions = array_remove(permissions, 'tco.tennis:edit') where 'tco.tennis:edit' = any(permissions);

-- Angepinnte Favoriten (Pfade): Der Stern am Tennissimulator zeigt jetzt auf die Club-Tour, ohne Doppelte.
update core.benutzer_einstellungen e
   set wert = (select coalesce(jsonb_agg(p order by n), '[]'::jsonb)
                 from (select p, min(n) as n
                         from (select case when x = '/tco/tennis' then '/tco/tour' else x end as p, n
                                 from jsonb_array_elements_text(e.wert) with ordinality as t(x, n)) a
                        group by p) b),
       geaendert = now()
 where e.schluessel = 'favoriten' and jsonb_typeof(e.wert) = 'array' and e.wert ? '/tco/tennis';

-- Funktionsschalter: Die App „Tennissimulator“ gibt es nicht mehr. War sie abgeschaltet, bleibt nur dieser Schalter zurück –
-- die Club-Tour (mit dem Reiter „Training“) schaltet man unter ihrem eigenen Namen.
delete from core.funktionen where id = 'a:tco:Tennissimulator';
