-- Trainingskinder spielen in den Ferien kostenfrei (Torsten, 02.01.2027): Adressnummer des Kindes, wenn die Buchung in einer wegen
-- der Ferien freigegebenen Trainingszeit liegt und darum nichts kostet (platz/jugendfrei.ts). Leer = normaler Preis.
-- Abgerechnet wird sie trotzdem: Die Rechnung nennt die Stunde mit 0 € und dem Hinweis auf den Trainingstermin.
alter table tco.bookings add column if not exists jugend_adrnr text;
comment on column tco.bookings.jugend_adrnr is 'kostenfreie Ferienstunde: Adressnummer des Kindes im Jugendtraining';
alter table tco.rgpos add column if not exists jugendfrei boolean not null default false;
comment on column tco.rgpos.jugendfrei is 'Ferienstunde eines Trainingskinds: 0 € mit Hinweis „Buchung eines Trainingstermins“';
