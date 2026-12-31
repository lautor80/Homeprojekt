-- Antwort des Frachtführers auf die Erinnerung: persönlicher Link (Seite /rueckmeldung) und Antwortformular in der E-Mail.
-- Doku: docs/transport/erinnerung-an-frachtfuehrer.md
create table transport.erinnerung_links (
  token_hash   text primary key,               -- SHA-256; der Token steht nur im Link
  code         text not null unique,           -- Referenz „EF-…“ in Betreff und Text, erkennt die Antwort im Maileingang
  empfaenger   text not null,                  -- E-Mail-Adressen, an die die Erinnerung ging
  sprache      char(1) not null default 'D' check (sprache in ('D', 'E')),
  mailtext     text not null,                  -- unser eigener Text: in der Antwort zitiert, gehört also nicht zur Antwort
  termine      jsonb not null,                 -- [{ nr, pos, art, datum, adrnr }]
  erstellt_am  timestamptz not null default now(),
  gueltig_bis  timestamptz not null
);

alter table transport.rueckmeldungen
  -- wer den Status gesetzt hat; Einträge von Hand überschreibt der Frachtführer nie
  add column quelle text check (quelle in ('hand', 'link', 'mail')),
  -- Antwort, die ein Mensch ansehen muss (nicht eindeutig oder von Hand schon etwas eingetragen)
  add column antwort text;
update transport.rueckmeldungen set quelle = 'hand' where gemeldet_am is not null;

-- Platzhalter {ANTWORT}: Link und Antwortformular bzw. „Eine kurze Antwort genügt“. Selbst geänderte Texte bleiben, dort steht der Block am Ende.
update transport.mailtexte set text = replace(text, 'Eine kurze Antwort auf diese E-Mail genügt.', E'\n{ANTWORT}') where art = 'U' and sprache = 'D';
update transport.mailtexte set text = replace(text, 'A short reply to this e-mail is enough.', E'\n{ANTWORT}') where art = 'U' and sprache = 'E';
