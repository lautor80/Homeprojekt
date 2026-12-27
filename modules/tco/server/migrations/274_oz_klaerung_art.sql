-- Online-Zahlung: Klärungsfälle, die nur an der Buchhaltung hängen (Verrechnungskonto fehlt oder ist das Erlöskonto, Periode
-- geschlossen …), holt das Portal selbst nach, sobald die Buchung möglich ist. klaerung_art = 'BUCHUNG' kennzeichnet sie;
-- leer = fachlicher Klärungsfall (doppelt bezahlt, Vorkasse verfallen …), den der Kassenwart entscheidet.
alter table tco.oz_zahlungen add column if not exists klaerung_art text check (klaerung_art is null or klaerung_art = 'BUCHUNG');
update tco.oz_zahlungen set klaerung_art = 'BUCHUNG'
 where status = 'BEZAHLT' and geklaert_am is null and internenr is null and klaerung_art is null
   and (klaerung like 'Bitte folgende Umsätze prüfen:%' or klaerung like 'Kein Verrechnungskonto für %');
create index if not exists oz_zahlungen_nachholen on tco.oz_zahlungen (id) where klaerung_art = 'BUCHUNG' and geklaert_am is null;
