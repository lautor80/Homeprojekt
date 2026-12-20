-- Hallenrechnungen zusammenfassen (20.12.2026): Positionen einer Rechnung (z. B. eines Kindes) wandern auf die Rechnung eines
-- anderen Zahlers (Eltern, Geschwister). Die abgebende Rechnung behält ihre Nummer (keine Lücke im Nummernkreis), steht danach
-- auf 0 € und im neuen Status 7 „Zusammengefasst“ mit Verweis auf die aufnehmende Rechnung. Das Zusammenfassen lässt sich
-- zurücknehmen, solange die aufnehmende Rechnung nicht versendet, bezahlt oder gebucht ist.
--  rgkopf.zusammengefasst_in   aufnehmende Rechnung (nur bei Status 7)
--  rgpos.fuer                  für wen die Position ist („für Adriano Lermen – …“ auf der Rechnung des Zahlers);
--                              auch beim Zuordnen von Buchungen auf die Rechnung des Hauptzahlers
--  rgpos.herkunft_rgnr/_rgpos  ursprüngliche Rechnung und Position (für das Zurücknehmen)
--  rgpos.herkunft_fuer         „für“ der Position vor dem Zusammenfassen (meist leer)
alter table tco.rgkopf add column if not exists zusammengefasst_in text references tco.rgkopf (rgnr_txt);
create index if not exists rgkopf_zusammengefasst_idx on tco.rgkopf (zusammengefasst_in) where zusammengefasst_in is not null;
alter table tco.rgpos add column if not exists fuer text;
alter table tco.rgpos add column if not exists herkunft_rgnr text;
alter table tco.rgpos add column if not exists herkunft_rgpos int;
alter table tco.rgpos add column if not exists herkunft_fuer text;
