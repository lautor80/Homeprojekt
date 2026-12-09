-- Neuigkeit mit PDF (09.12.2026): An eine eigene Neuigkeit kann ein PDF angehängt werden (z. B. Infoblatt, Schulungsunterlage).
alter table core.neuigkeiten add column if not exists pdf bytea;
alter table core.neuigkeiten add column if not exists pdf_name text not null default '';
alter table core.neuigkeiten add column if not exists pdf_groesse bigint not null default 0;
comment on column core.neuigkeiten.pdf is 'angehängtes PDF der Neuigkeit';
-- Beleg weiterhin nur für die Angaben, nicht für die Datei
select core.enable_audit('core.neuigkeiten', 'NEUIGKEIT', 'id', '', 'pdf,geaendert_am');
