-- Issue 687: Checklisten (vor allem die jährlichen Pflichttermine, Issue 688) einem Ressort des Vorstands zuordnen.
-- Aufgaben aus der Checkliste ohne eigene verantwortliche Person gehen dann an die Person, die für das Ressort handelt
-- (bei aktiver Vertretung an die Vertretung); das Thema der Aufgaben trägt das Ressort (Hinweis „Wer entscheidet“).
alter table tco.cl_checklisten add column if not exists ressort_id int references tco.vs_ressorts (id) on delete set null;
