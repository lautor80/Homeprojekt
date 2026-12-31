-- Erinnerung an die Frachtführer am Lade- und Entladetag (Job „transport.erinnerung“) und ihre Rückmeldung je Fahrt.
-- Doku: docs/transport/erinnerung-an-frachtfuehrer.md
create table transport.rueckmeldungen (
  auftragsnr      text not null references transport.auftraege(auftragsnr) on delete cascade,
  pos             smallint not null check (pos >= 1),              -- Fahrt: 1 = Felder des Auftrags, ab 2 = transport.fahrten
  art             char(1) not null check (art in ('L', 'E')),      -- L = Laden, E = Entladen
  datum           date,                                            -- Termin, für den die Zeile gilt; wird er verschoben, zählt sie nicht mehr
  status          text not null default 'offen' check (status in ('offen', 'ok', 'problem')),
  notiz           text,
  gemeldet_am     timestamptz,                                     -- Status gesetzt
  gemeldet_von    text,
  erinnert_am     timestamptz,                                     -- letzte E-Mail an den Frachtführer
  erinnert_an     text,
  erinnert_modus  text check (erinnert_modus in ('entwurf', 'senden')),
  fehler          text,                                            -- letzter Versand gescheitert
  primary key (auftragsnr, pos, art)
);
select core.enable_audit('transport.rueckmeldungen', 'AUFTRAG', 'auftragsnr');

-- abweichendes Entladedatum einer weiteren Fahrt (wie ladedatum); leer = Termin der letzten Entladestelle
alter table transport.fahrten add column entladedatum date;
-- Auftrag von der Erinnerung ausnehmen
alter table transport.auftraege add column nicht_erinnern boolean not null default false;
-- Einstellungen: { laden, entladen, modus, absender }
alter table transport.workflow_einstellungen add column erinnerung jsonb;

-- E-Mail-Text U = Bitte um Update
alter table transport.mailtexte drop constraint mailtexte_art_check;
alter table transport.mailtexte add constraint mailtexte_art_check check (art in ('T', 'L', 'R', 'U'));
insert into transport.mailtexte (art, sprache, text) values
  ('U', 'D', E'{ANREDE},\n\nbitte geben Sie uns ein kurzes Update zu den heutigen Terminen:\n\n{TERMINE}\n\nIst geladen bzw. entladen worden? Falls es später wird: Wann rechnen Sie damit?\nEine kurze Antwort auf diese E-Mail genügt.\n\nMit freundlichen Grüßen'),
  ('U', 'E', E'{ANREDE},\n\nplease send us a short update on today''s appointments:\n\n{TERMINE}\n\nHas the truck been loaded or unloaded? If it is delayed, when do you expect it?\nA short reply to this e-mail is enough.\n\nBest regards')
on conflict (art, sprache) do nothing;
