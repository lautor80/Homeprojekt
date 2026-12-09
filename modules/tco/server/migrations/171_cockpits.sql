-- Cockpits (BI-Stufe B1): eigene Übersichten aus Bausteinen des Katalogs der Präsentationen (Kennzahlen, Diagramme,
-- Tabellen, Eigene Werte/Diagramme). Gespeichert wird nur der Aufbau; Werte rechnet der Server mit den Rechten des Betrachters.
create table if not exists tco.cockpits (
  id serial primary key,
  name text not null,
  beschreibung text not null default '',
  -- [{ id, typ: KPI|DIAGRAMM|TABELLE, schluessel, breite: 1..4 }]
  bausteine jsonb not null default '[]',
  -- PRIVAT: nur der Besitzer; ALLE: jeder mit „Cockpits ansehen“
  freigabe text not null default 'PRIVAT' check (freigabe in ('PRIVAT', 'ALLE')),
  besitzer uuid not null references core.users(id) on delete cascade,
  angelegt_am timestamptz not null default now(),
  angelegt_von text,
  geaendert_am timestamptz,
  geaendert_von text
);
create index if not exists cockpits_besitzer on tco.cockpits (besitzer);
comment on table tco.cockpits is 'Cockpits: eigene Übersichten aus Bausteinen des Katalogs der Präsentationen';
select core.enable_audit('tco.cockpits', 'COCKPIT', 'id', '', 'angelegt_am,geaendert_am,geaendert_von');

-- Ansehen: alle Rollen, die die Vereinsübersicht sehen; Anlegen/Teilen: Rollen, die Eigene Werte definieren
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'tco.cockpit:display' from core.role_permissions where permission = 'tco.dashboard:display'
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'tco.cockpit:edit' from core.role_permissions where permission = 'tco.werte:edit'
on conflict do nothing;
