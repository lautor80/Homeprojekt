-- Gutscheine und Zehnerkarten für die Hallennutzung (Tennishalle → Gutscheine, Mein Bereich → Meine Gutscheine).
-- WERT = Guthaben in Euro, STUNDEN = Guthaben in Stunden (Zehnerkarte). Ausgestellt mit Nummer und Einlösecode; nach dem
-- Einlösen hängt das Guthaben an einer Person (Adressnummer wie an der Hallenrechnung). Verrechnet wird automatisch, sobald
-- Buchungen der Person auf eine Rechnung kommen: als eigene Rechnungsposition mit negativem Betrag (tco.rgpos.gutschein_id).

create table tco.gs_gutscheine (
  id             serial primary key,
  nummer         text not null unique,                                        -- G-JJJJ-nnn bzw. Z-JJJJ-nnn
  art            text not null check (art in ('WERT', 'STUNDEN')),
  wert           numeric(10,2) not null check (wert > 0),                     -- Euro bzw. Stunden
  preis          numeric(10,2) not null default 0 check (preis >= 0),         -- Verkaufspreis
  code           text not null unique,                                        -- Einlösecode (steht auf dem Gutschein)
  fuer           text,                                                        -- „für …“ auf dem Gutschein
  von            text,                                                        -- „von …“
  widmung        text,
  gueltig_bis    date not null,
  status         text not null default 'AUSGESTELLT' check (status in ('AUSGESTELLT', 'EINGELOEST', 'STORNIERT')),
  adrnr          text,                                                        -- Inhaber nach dem Einlösen
  inhaber        text,                                                        -- Name des Inhabers zum Zeitpunkt des Einlösens
  konto          text not null check (trim(konto) <> ''),                     -- Erlöskonto des Verkaufs; Einlösung als Minuszeile darauf
  bezahlt_am     date,
  zahlart        text check (zahlart is null or zahlart in ('BAR', 'UEBERWEISUNG', 'RECHNUNG', 'GESCHENK')),
  ausgestellt_von text,
  ausgestellt_am timestamptz not null default now(),
  eingeloest_am  timestamptz,
  eingeloest_von text,
  storno_grund   text
);
create index gs_gutscheine_adrnr on tco.gs_gutscheine (adrnr) where adrnr is not null;
-- der Code erscheint in den Änderungsbelegen nur maskiert
select core.enable_audit('tco.gs_gutscheine', 'GUTSCHEIN', 'id', 'code', 'ausgestellt_am,eingeloest_am');

-- Verbrauch je Rechnung: menge = verbrauchte Euro bzw. Stunden, betrag = Gutschrift auf der Rechnung in Euro
create table tco.gs_bewegungen (
  id           serial primary key,
  gutschein_id int not null references tco.gs_gutscheine (id),
  rgnr_txt     text not null references tco.rgkopf (rgnr_txt),
  menge        numeric(10,2) not null check (menge > 0),
  betrag       numeric(10,2) not null check (betrag > 0),
  am           timestamptz not null default now(),
  unique (gutschein_id, rgnr_txt)
);
create index gs_bewegungen_rg on tco.gs_bewegungen (rgnr_txt);

-- Rechnungsposition einer Einlösung (bid leer, Betrag negativ)
alter table tco.rgpos add column if not exists gutschein_id int references tco.gs_gutscheine (id);

-- Einstellungen: Erlöskonto, das beim Ausstellen vorgeschlagen wird
create table tco.gs_cfg (
  id    int primary key default 1 check (id = 1),
  konto text
);
insert into tco.gs_cfg (id) values (1) on conflict do nothing;

-- Rechte: ansehen/ausstellen – wer die Hallenabrechnung ansieht bzw. pflegt; eigene einlösen – Mitglieder und Hallennutzer
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'tco.gutschein:display' from core.role_permissions where permission in ('tco.halle:display', 'tco.halle:edit')
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'tco.gutschein:edit' from core.role_permissions where permission = 'tco.halle:edit'
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select id, 'tco.gutschein:einloesen' from core.roles where id in ('MITGLIED', 'HALLENNUTZER')
union
select role_id, 'tco.gutschein:einloesen' from core.role_permissions where permission = 'tco.platzbuchung:edit'
on conflict do nothing;
