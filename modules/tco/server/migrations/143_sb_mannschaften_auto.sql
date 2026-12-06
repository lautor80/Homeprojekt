-- Spielberichte → Mannschaften: Zuordnung Mannschaft → Mitgliedergruppe lernt der nuLiga-Abgleich selbst (auto = true);
-- von Hand gesetzte Zuordnungen (auto = false, auch alle bisherigen) überschreibt er nie. Dazu der Mannschaftsführer laut nuLiga.
alter table tco.sb_mannschaften add column if not exists auto boolean not null default false;
alter table tco.sb_mannschaften add column if not exists nuliga_mf text;
