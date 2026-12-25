-- „Meine Wohnung“ für Mieter (25.12.2026, Stufe 6 „Pflege der Vermietung vereinfachen“)

-- Mieter sehen die voraussichtlichen Nebenkosten erst, wenn der Vermieter sie für das Haus freigibt
alter table miete.objekt add column nk_prognose boolean not null default false;

-- Die Rolle „Mieter“ (gibt es, sobald der Betreiber sie angelegt hat) bekommt die neue App; ihre übrigen Rechte bleiben
insert into core.role_permissions (role_id, permission)
select id, 'miete.meine:display' from core.roles where id = 'MIETER' on conflict do nothing;
