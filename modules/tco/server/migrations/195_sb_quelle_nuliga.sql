-- Spielberichte von Auswärtsspielen kommen aus nuLiga (dort erfasst der Gastgeber das Ergebnis) und werden im Portal
-- nicht gepflegt: Herkunft des Berichts und nuLiga-Nummer des Spielberichts (meetingReport?meeting=…)
alter table tco.sb_berichte add column if not exists quelle text not null default 'portal';
alter table tco.sb_berichte drop constraint if exists sb_berichte_quelle_check;
alter table tco.sb_berichte add constraint sb_berichte_quelle_check check (quelle in ('portal', 'nuliga'));
alter table tco.sb_berichte add column if not exists nuliga_meeting text check (nuliga_meeting is null or nuliga_meeting ~ '^\d{1,12}$');
