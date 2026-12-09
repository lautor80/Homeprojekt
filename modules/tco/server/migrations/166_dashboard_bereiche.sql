-- Vereinsübersicht: Leserecht je Bereich (Mitglieder, Finanzen, Clubhaus, Jugend, Halle, Instandhaltung, Portal-Benutzer).
-- Wer die Vereinsübersicht bisher sieht, sieht weiter alle Bereiche – einschränken lässt es sich danach in der Rollenpflege.
insert into core.role_permissions (role_id, permission)
select distinct r.role_id, b.recht
  from core.role_permissions r
 cross join (values ('tco.dashboard:mitglieder'), ('tco.dashboard:finanzen'), ('tco.dashboard:clubhaus'), ('tco.dashboard:jugend'),
                    ('tco.dashboard:halle'), ('tco.dashboard:instandhaltung'), ('tco.dashboard:benutzer')) as b(recht)
 where r.permission = 'tco.dashboard:display'
on conflict do nothing;
