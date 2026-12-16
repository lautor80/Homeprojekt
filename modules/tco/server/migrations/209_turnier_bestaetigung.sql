-- Turniere: Ergebnisse von Spielern bestätigt der Gegner (16.12.2026). Trägt ein Spieler über seinen persönlichen Link
-- (oder „Meine Turniere“) ein Ergebnis ein, gilt es sofort, bleibt aber vorläufig, bis die Gegenseite bestätigt oder
-- 48 Stunden ohne Widerspruch vergehen. Ein Widerspruch landet im Arbeitsvorrat der Turnierleitung.
-- eingetragen_tn: Teilnehmer, der eingetragen hat (null = Turnierleitung bzw. QR-Code am Platz).
alter table tco.turnier_spiele
  add column if not exists eingetragen_tn  int references tco.turnier_teilnehmer (id) on delete set null,
  add column if not exists bestaetigt_am   timestamptz,
  add column if not exists bestaetigt_von  text,
  add column if not exists widerspruch     text,
  add column if not exists widerspruch_am  timestamptz;

-- Mein Bereich → Meine Turniere: eigenes Recht, vorbelegt für alle Rollen mit „Meine Daten“ (wie Arbeitsstunden, Mannschaftsmeldung)
insert into core.role_permissions (role_id, permission)
select role_id, 'tco.turniermeine:edit' from core.role_permissions where permission = 'tco.meinedaten:edit'
on conflict do nothing;
