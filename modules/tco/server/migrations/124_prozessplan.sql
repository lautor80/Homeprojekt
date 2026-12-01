-- Prozesslandschaft als U-Bahnplan (Menü Vorstand): ein Plan für den Verein – Knoten, Linien und Verbindungen als JSON.
-- Ohne Zeile gilt der Standardplan aus dem Code (modules/tco/server/prozessplan/standard.ts).
create table tco.prozessplan (
  id            smallint primary key default 1 check (id = 1),
  plan          jsonb not null,
  geaendert_am  timestamptz not null default now(),
  geaendert_von text
);
select core.enable_audit('tco.prozessplan', 'PROZESSPLAN', 'id', '', 'geaendert_am,geaendert_von');

-- Rechte: ansehen, wer Vorstandssitzungen ansieht; bearbeiten, wer sie protokolliert
insert into core.role_permissions (role_id, permission)
select distinct rp.role_id, 'tco.prozessplan:display' from core.role_permissions rp where rp.permission = 'tco.vorstand:display'
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select distinct rp.role_id, 'tco.prozessplan:edit' from core.role_permissions rp where rp.permission = 'tco.vorstand:edit'
on conflict do nothing;
