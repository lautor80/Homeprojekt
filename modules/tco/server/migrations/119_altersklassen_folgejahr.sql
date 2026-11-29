-- Altersklassen Folgejahr (Menü Jugend): Auswertung der Mitgliedergruppen mit dem Alter im Folgejahr.
-- Rechte für Sportwart und Jugendwart: die Rolle SPORTWART, jede Rolle, die Spielerdaten pflegt (tco.sport:edit) oder das
-- Schnuppertraining betreut (tco.schnupper:edit), und jede Rolle, die „Jugendwart“ heißt.
insert into core.role_permissions (role_id, permission)
select distinct r.id, x.p
  from core.roles r, (values ('tco.altersklassen:display'), ('tco.altersklassen:edit')) as x(p)
 where r.id in ('SPORTWART', 'JUGENDWART')
    or lower(r.name) like '%jugendwart%' or lower(r.name) like '%sportwart%'
    or exists (select 1 from core.role_permissions rp where rp.role_id = r.id and rp.permission in ('tco.sport:edit', 'tco.schnupper:edit'))
on conflict do nothing;
