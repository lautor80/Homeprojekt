-- Gutscheine (Tennishalle → Gutscheine) zeigen alle Gutscheine mit Inhaber – das ist Verwaltung, nicht für Mitglieder und
-- Hallennutzer (Torsten 20.12.2026). Migration 156 hatte „Gutscheine ansehen“ jeder Rolle mit „Hallenabrechnung ansehen“ gegeben,
-- dadurch auch den Rollen der Mitglieder bzw. Hallenbucher; darüber sahen sie auch die Kontenfindung. Eigene Gutscheine sehen
-- und einlösen bleibt (tco.gutschein:einloesen, Meine Gutscheine).
delete from core.role_permissions
 where permission in ('tco.gutschein:display', 'tco.gutschein:edit')
   and role_id in (select id from core.roles
                    where id in ('MITGLIED', 'HALLENNUTZER') or name ilike '%hallenbucher%' or name ilike '%hallennutzer%');
