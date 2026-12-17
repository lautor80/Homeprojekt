-- Dokumentensuche: Suchbereich „Buchhaltung“ (17.12.2026)
--
-- Rechnungen und Belege (Hallenrechnungen, Zeitnachweise Jugendtraining, Lastschriftläufe, Verzehrbelege,
-- Clubhausabrechnungen, FI-Belege) liegen in Paperless im Speicherpfad „Buchhaltung“ (paperless-kontexte.ts). Ohne eigenen
-- Bereich fand sie nur, wer alle Paperless-Dokumente sehen darf. Sichtbar mit dem Recht der FI-Belege.

insert into tco.ds_bereich (bezeichnung, speicherpfad, recht, sort)
select 'Buchhaltung: Rechnungen und Belege', 'Buchhaltung', 'tco.fi:display', 30
where not exists (select 1 from tco.ds_bereich where speicherpfad = 'Buchhaltung' and dokumenttyp is null);
