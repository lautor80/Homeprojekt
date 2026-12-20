-- Eigenes Recht „Nur Zählerstände erfassen“ (20.12.2026, Torsten), z. B. für einen Hausmeister am Handy per QR-Code.
-- Wer bisher Zähler pflegen durfte, darf weiter erfassen (das Pflegerecht setzt das neue Recht voraus).
insert into core.role_permissions (role_id, permission)
select role_id, 'miete.ablesung:edit' from core.role_permissions where permission = 'miete.zaehler:edit'
on conflict do nothing;
