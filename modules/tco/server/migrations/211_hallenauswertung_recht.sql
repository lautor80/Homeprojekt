-- Hallenauswertung bekommt ein eigenes Recht (17.12.2026, Torsten). Vorbelegung: alle Rollen, die heute die
-- Hallenabrechnung ansehen dürfen – bis dahin galt dieses Recht auch für die Auswertung.
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'tco.halle:auswertung' from core.role_permissions where permission = 'tco.halle:display'
on conflict do nothing;
