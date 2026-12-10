-- Kassenprüfer sehen die Belege der Stichprobe (Dokumente aus Paperless wie in FI Belege): Leserecht auf FI für alle Rollen,
-- die prüfen dürfen. Nur Anzeige – Buchen bleibt getrennt (Funktionstrennung prüft tco.fi:buchen, nicht display).
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'tco.fi:display' from core.role_permissions where permission = 'tco.kassenpruefung:pruefen'
on conflict do nothing;
