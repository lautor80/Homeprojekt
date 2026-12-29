-- Club-Tour: sechs weitere Matchpläne (Liste wie PLAN_IDS in modules/tco/web/tennis/logik/spieler.ts)
alter table tco.tour_meldungen drop constraint if exists tour_meldungen_plan_check;
alter table tco.tour_meldungen add constraint tour_meldungen_plan_check check (plan in ('sicher', 'konter', 'druckRH', 'druckVH', 'vorhand', 'tempo', 'returnDruck', 'netz', 'aufschlagNetz', 'variation', 'locken'));
alter table tco.tour_forderungen drop constraint if exists tour_forderungen_plan_von_check;
alter table tco.tour_forderungen add constraint tour_forderungen_plan_von_check check (plan_von in ('sicher', 'konter', 'druckRH', 'druckVH', 'vorhand', 'tempo', 'returnDruck', 'netz', 'aufschlagNetz', 'variation', 'locken'));
alter table tco.tour_forderungen drop constraint if exists tour_forderungen_plan_an_check;
alter table tco.tour_forderungen add constraint tour_forderungen_plan_an_check check (plan_an in ('sicher', 'konter', 'druckRH', 'druckVH', 'vorhand', 'tempo', 'returnDruck', 'netz', 'aufschlagNetz', 'variation', 'locken'));
