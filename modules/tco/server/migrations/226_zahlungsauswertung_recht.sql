-- Zahlungsauswertung (Finanzen → Zahlungsauswertung, 18.12.2026) mit eigenem Recht. Vorbelegung: alle Rollen, die die App
-- „Zahlungen“ ansehen dürfen – die Auswertung zeigt dieselben Daten über mehrere Jahre.
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'tco.onlinezahlung:auswertung' from core.role_permissions where permission = 'tco.onlinezahlung:display'
on conflict do nothing;
