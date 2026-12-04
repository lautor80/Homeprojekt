-- Vorstandssitzungen „Folie generieren“: neues Recht tco.vorstand:folie für alle Rollen, die Vorstandssitzungen
-- und Präsentationen sehen dürfen (Voraussetzungen des Rechts).
insert into core.role_permissions (role_id, permission)
select distinct a.role_id, 'tco.vorstand:folie'
  from core.role_permissions a
  join core.role_permissions b on b.role_id = a.role_id and b.permission = 'tco.praesentation:display'
 where a.permission = 'tco.vorstand:display'
on conflict do nothing;
