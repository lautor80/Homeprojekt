-- Serienbuchung in die Platzverwaltung übernommen (15.12.2026): Hallenwart und Sportwart arbeiten mit denselben
-- Informationen (Belegung, Abos, Serien) und sind teils dieselben Personen. Wer bisher eines der beiden Rechte hatte,
-- bekommt das andere dazu – die Rollen sehen danach dieselbe App mit allen Reitern und „Serie buchen“.

-- Rollen, die die Platzverwaltung erst jetzt bekommen, erhalten wie in 117 auch „Abo-Termine stornieren“
-- (vor dem Übertragen von tco.platz:admin, damit bewusst entzogene Rechte anderer Rollen nicht zurückkommen)
insert into core.role_permissions (role_id, permission)
select distinct s.role_id, 'tco.platz:abotermine'
  from core.role_permissions s
 where s.permission = 'tco.platz:serie'
   and not exists (select 1 from core.role_permissions a where a.role_id = s.role_id and a.permission = 'tco.platz:admin')
on conflict do nothing;

insert into core.role_permissions (role_id, permission)
select distinct role_id, 'tco.platz:admin' from core.role_permissions where permission = 'tco.platz:serie'
on conflict do nothing;

insert into core.role_permissions (role_id, permission)
select distinct role_id, 'tco.platz:serie' from core.role_permissions where permission = 'tco.platz:admin'
on conflict do nothing;
