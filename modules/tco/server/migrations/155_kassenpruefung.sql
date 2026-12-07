-- Kassenprüfung als eigener Ablauf (Finanzen → Kassenprüfung): je Geschäftsjahr eine Prüfung mit Beständen der Geldkonten,
-- Stichprobe der Belege, Feststellungen mit Stellungnahme und Prüfbericht für die Generalversammlung.
-- Die Prüfung liest die Buchhaltung nur – sie bucht und ändert dort nichts.

create table tco.kp_pruefungen (
  id               serial primary key,
  jahr             int not null unique check (jahr between 2000 and 2200),               -- geprüftes Geschäftsjahr
  status           text not null default 'OFFEN' check (status in ('OFFEN', 'ABGESCHLOSSEN')),
  pruefer          text not null default '',                                             -- Namen der Kassenprüfer
  datum            date,                                                                 -- Tag der Prüfung
  ergebnis         text check (ergebnis is null or ergebnis in ('OHNE', 'MIT')),         -- ohne / mit Beanstandungen
  entlastung       boolean,                                                              -- Empfehlung, den Vorstand zu entlasten
  bericht          text,                                                                 -- freier Text des Prüfberichts
  angelegt_von     text,
  angelegt_am      timestamptz not null default now(),
  abgeschlossen_von text,
  abgeschlossen_am timestamptz
);
select core.enable_audit('tco.kp_pruefungen', 'KASSENPRUEFUNG', 'id', '', 'angelegt_am');

-- Bestände der Geldkonten zum Jahresende: Saldo laut Portal (beim Anlegen festgehalten) gegen den Saldo laut Auszug/Zählung
create table tco.kp_bestaende (
  pruefung_id  int not null references tco.kp_pruefungen (id) on delete cascade,
  konto        text not null,
  name         text,
  saldo_portal numeric(15,2) not null,
  saldo_beleg  numeric(15,2),                                                            -- laut Kontoauszug bzw. Kassenzählung
  bemerkung    text,
  primary key (pruefung_id, konto)
);
select core.enable_audit('tco.kp_bestaende', 'KASSENPRUEFUNG', 'pruefung_id');

-- Stichprobe: FI-Belege (interne Nummer) mit dem Ergebnis der Prüfung
create table tco.kp_belege (
  id           serial primary key,
  pruefung_id  int not null references tco.kp_pruefungen (id) on delete cascade,
  internenr    text not null,
  datum        date,
  text         text,
  betrag       numeric(15,2) not null default 0,                                         -- Bewegung auf den Geldkonten
  konto        text,
  grund        text not null check (grund in ('ZUFALL', 'BETRAG', 'HAND')),              -- warum der Beleg in der Stichprobe ist
  ergebnis     text not null default 'OFFEN' check (ergebnis in ('OFFEN', 'OK', 'BEANSTANDET')),
  bemerkung    text,
  geprueft_von text,
  geprueft_am  timestamptz,
  unique (pruefung_id, internenr)
);
select core.enable_audit('tco.kp_belege', 'KASSENPRUEFUNG', 'pruefung_id', '', 'geprueft_am');

-- Feststellungen der Prüfer mit Stellungnahme des Kassenwarts
create table tco.kp_feststellungen (
  id            serial primary key,
  pruefung_id   int not null references tco.kp_pruefungen (id) on delete cascade,
  text          text not null check (trim(text) <> ''),
  schwere       text not null default 'HINWEIS' check (schwere in ('HINWEIS', 'MANGEL')),
  stellungnahme text,
  erledigt      boolean not null default false,
  erfasst_von   text,
  erfasst_am    timestamptz not null default now()
);
select core.enable_audit('tco.kp_feststellungen', 'KASSENPRUEFUNG', 'pruefung_id', '', 'erfasst_am');

-- Rechte: ansehen – wer den Jahresabschluss sieht; Stellung nehmen – wer bucht (Kassenwart); prüfen – die Rolle der Kassenprüfer,
-- soweit es sie gibt (sonst vergibt der Verein das Recht in der Rollenpflege).
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'tco.kassenpruefung:display' from core.role_permissions where permission in ('tco.abschluss:display', 'tco.fi:buchen')
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'tco.kassenpruefung:stellung' from core.role_permissions where permission = 'tco.fi:buchen'
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select r.id, p.permission from core.roles r cross join (values ('tco.kassenpruefung:display'), ('tco.kassenpruefung:pruefen')) as p(permission)
 where r.id = 'TCO_KASSENPRUEFER'
on conflict do nothing;
