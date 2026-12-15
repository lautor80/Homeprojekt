-- Nutzungsstatistik je Funktion (Administration → Statistik), zwei Ebenen:
-- AKTION:   Klick auf einen Knopf, Menüeintrag, Reiter oder Umschalter in einer App (pfad = App, aktion = sichtbarer
--           Text, art_ui = Knopf/Menü/Reiter/Umschalter) – gemeldet von der Oberfläche (web/src/klickNutzung.ts).
-- FUNKTION: erfolgreiche Anfrage an eine Schnittstelle mit Recht (recht = Recht der Rollenpflege, pfad = Methode +
--           Route, aendern = POST/PUT/PATCH/DELETE) – erfasst im Server (statistik.ts registerFunktionsNutzung).
-- Löschfrist wie bisher 25 Monate (statistik.ts aufraeumen).
alter table core.nutzung drop constraint if exists nutzung_art_check;
alter table core.nutzung add constraint nutzung_art_check check (art in ('LOGIN', 'APP', 'FUNKTION', 'AKTION'));
alter table core.nutzung add column if not exists recht text;
alter table core.nutzung add column if not exists aendern boolean;
alter table core.nutzung add column if not exists aktion text;
alter table core.nutzung add column if not exists art_ui text;
create index if not exists nutzung_funktion_idx on core.nutzung (recht, zeit) where art = 'FUNKTION';
create index if not exists nutzung_aktion_idx on core.nutzung (pfad, aktion, zeit) where art = 'AKTION';
