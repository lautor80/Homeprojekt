-- App „Hallenabrechnung“ heißt „Rechnungen verwalten“ (26.12.2026, Wunsch Torsten): Sie rechnet längst auch Winterhallenrunde,
-- Sponsoren und Gutscheine ab. Pfad (/tco/halle), Rechte (tco.halle:*) und Tabellen bleiben.

-- Funktionsschalter: Die Id einer App enthält ihren Namen. Ein gesetzter Schalter (abgeschaltet oder Zeitraum) zieht mit um.
update core.funktionen set id = 'a:tco:Rechnungen verwalten'
 where id = 'a:tco:Hallenabrechnung'
   and not exists (select 1 from core.funktionen where id = 'a:tco:Rechnungen verwalten');
delete from core.funktionen where id = 'a:tco:Hallenabrechnung';
