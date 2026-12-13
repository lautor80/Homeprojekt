-- Issue 687, Ausbau: Vertretung aktiv schalten. Ist die zuständige Person abwesend (von–bis, beide Tage eingeschlossen),
-- handelt in dieser Zeit die Vertretung: Sie wird als Verantwortliche vorgeschlagen und im Hinweis „Wer entscheidet“ genannt.
alter table tco.vs_ressorts add column if not exists abwesend_von date;
alter table tco.vs_ressorts add column if not exists abwesend_bis date;
alter table tco.vs_ressorts drop constraint if exists vs_ressorts_abwesend_ck;
alter table tco.vs_ressorts add constraint vs_ressorts_abwesend_ck
  check ((abwesend_von is null) = (abwesend_bis is null) and (abwesend_von is null or abwesend_bis >= abwesend_von));
