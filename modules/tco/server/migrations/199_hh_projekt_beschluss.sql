-- Beschluss wirkt auf das Projekt (Zusammenspiel Themen/Checklisten/Projekte, Punkt 3): Die Entscheidung über einen
-- Projektantrag merkt sich, auf welchem Beschluss sie beruht – Beschluss einer Sitzung (vs_eintraege) oder Umlaufbeschluss.
alter table tco.hh_projekt_verlauf add column if not exists eintrag_id int references tco.vs_eintraege (id) on delete set null;
alter table tco.hh_projekt_verlauf add column if not exists umlauf_id  int references tco.vs_umlauf (id) on delete set null;
