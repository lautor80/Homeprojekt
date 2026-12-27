-- Förderschreiben als PDF im TCO-Layout (docs/tco/foerderung.md): Der Wortlaut der Schreiben steht als Textbausteine in den
-- Einstellungen (formatierter Text wie in den Protokollen, mit Platzhaltern). Ohne eigene Zeilen gelten die mitgelieferten
-- Texte aus dem Programm. Dazu das Register der Vereinsunterlagen (docs/tco/vereinsunterlagen.md): Freistellungsbescheid,
-- Satzung, Registerauszug … liegen in Paperless, das Portal führt Art, Datum, Gültigkeit und die Verknüpfung.

create table if not exists tco.foe_textbausteine (
  id            serial primary key,
  art           text not null check (art in ('ANTRAG', 'NACHWEIS')),
  stelle_id     int references tco.foe_stellen (id) on delete cascade,     -- leer = für alle Förderstellen
  position      int not null,
  schluessel    text not null check (btrim(schluessel) <> ''),              -- „betreff“ = Betreffzeile, sonst frei
  ueberschrift  text not null default '',
  text          text not null default '',
  neue_seite    boolean not null default false,
  aktiv         boolean not null default true,
  geaendert_am  timestamptz not null default now(),
  geaendert_von text
);
create index if not exists foe_textbausteine_art on tco.foe_textbausteine (art, stelle_id, position);
select core.enable_audit('tco.foe_textbausteine', 'FOE_TEXT', 'id', '', 'geaendert_am,geaendert_von');

-- erstellte Schreiben: PDF (führend) oder Word
alter table tco.foe_schreiben add column if not exists format text not null default 'WORD' check (format in ('WORD', 'PDF'));

-- Vereinsunterlagen: die Datei liegt in Paperless, hier nur die Verknüpfung
create table if not exists tco.vereinsunterlagen (
  id            serial primary key,
  art           text not null check (art in ('FREISTELLUNG', 'FESTSTELLUNG', 'SATZUNG', 'REGISTER', 'VORSTAND', 'VERSICHERUNG', 'BANK', 'SONSTIGES')),
  bezeichnung   text not null check (btrim(bezeichnung) <> ''),
  datum         date,                                                       -- Datum des Dokuments (Bescheid vom …)
  gueltig_bis   date,                                                       -- leer = unbefristet
  notiz         text,
  paperless_id  int,
  dateiname     text,
  groesse       int,
  aktiv         boolean not null default true,                              -- nicht mehr aktiv = nicht mehr zur Auswahl
  erstellt_am   timestamptz not null default now(),
  erstellt_von  text,
  geaendert_am  timestamptz not null default now(),
  geaendert_von text
);
select core.enable_audit('tco.vereinsunterlagen', 'VEREINSUNTERLAGE', 'id', '', 'geaendert_am,geaendert_von,erstellt_am');

-- Rechte: ansehen, wer die Vorstandssitzungen sieht (Vorstand); pflegen, wer die Vereinsdaten pflegt
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'tco.unterlagen:display' from core.role_permissions where permission in ('tco.vorstand:display', 'tco.stammdaten:edit')
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'tco.unterlagen:edit' from core.role_permissions where permission = 'tco.stammdaten:edit'
on conflict do nothing;
