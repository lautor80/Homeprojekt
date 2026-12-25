-- Portalrollen je Mitgliedergruppe (25.12.2026, Torsten): Wer in der Gruppe oder einer ihrer Untergruppen ist, bekommt diese Rollen; wer sie
-- verlässt, verliert sie. Wirkt nur bei geschützten Gruppen (zuordnen_rollen). Beispiele: „Vorstand“ → Vorstand Basis, „Kassenprüfer“ → Kassenprüfer.
alter table tco.kal_gruppen add column if not exists portal_rollen text[] not null default '{}';
