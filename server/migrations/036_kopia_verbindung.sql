-- Sicherung (Kopia): „Verbindung testen“ wird als Lauf vermerkt (Art VERBINDUNG), damit die Seite dauerhaft zeigt,
-- ob und wann die Verbindung zur Nextcloud zuletzt geklappt hat – nicht nur als kurzer Hinweis.
alter table core.kopia_laeufe drop constraint if exists kopia_laeufe_art_check;
alter table core.kopia_laeufe add constraint kopia_laeufe_art_check check (art in ('SICHERUNG', 'PRUEFUNG', 'TEST', 'RUECKSICHERUNG', 'VERBINDUNG'));
