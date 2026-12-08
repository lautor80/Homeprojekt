-- Online-Zahlung (Echtzeit) über SumUp und PayPal: „Jetzt bezahlen“ für Hallenrechnungen, Teilnahmegebühren von
-- Veranstaltungen und den Kauf von Gutscheinen und Zehnerkarten (Mein Bereich). Das Portal legt beim Anbieter eine Zahlung
-- an, leitet auf dessen Bezahlseite weiter und fragt den Endstand immer selbst beim Anbieter ab (Rücksprung, Webhook, Job).
-- Bezahlt = Buchung in FI auf das Verrechnungskonto des Anbieters; die Auszahlung gleicht der Bankimport aus.

-- Einstellungen (Administration → Einstellungen → TC Oberthal → Online-Zahlung); Zugangsdaten in den Schnittstellen
create table tco.oz_cfg (
  id                 int primary key default 1 check (id = 1),
  sumup_aktiv        boolean not null default false,
  paypal_aktiv       boolean not null default false,
  konto_sumup        text,                         -- Verrechnungskonto SumUp online (Kontenstamm)
  konto_paypal       text,                         -- Verrechnungskonto PayPal (Kontenstamm)
  rechnung           boolean not null default true,  -- Hallenrechnungen
  gutschein          boolean not null default true,  -- Kauf von Gutscheinen und Zehnerkarten
  veranstaltung      boolean not null default true,  -- Teilnahmegebühren
  gutschein_min      numeric(8,2) not null default 10 check (gutschein_min > 0),
  gutschein_max      numeric(8,2) not null default 300 check (gutschein_max >= gutschein_min),
  hinweis            text
);
insert into tco.oz_cfg (id) values (1) on conflict do nothing;
select core.enable_audit('tco.oz_cfg', 'ONLINE_ZAHLUNG_CFG', 'id');

-- Je Zahlversuch eine Zeile. ziel/bezug: RECHNUNG = Rechnungsnummer, VERANSTALTUNG = Nummer der Veranstaltung,
-- GUTSCHEIN = leer (Angaben in daten; nach der Zahlung die Nummer des ausgestellten Gutscheins in ergebnis)
create table tco.oz_zahlungen (
  id           bigserial primary key,
  token        text not null unique,               -- Rücksprung-Adresse (zufällig, nicht erratbar)
  referenz     text not null unique,               -- Referenz beim Anbieter: TCO-OZ-<id>
  anbieter     text not null check (anbieter in ('SUMUP', 'PAYPAL')),
  ziel         text not null check (ziel in ('RECHNUNG', 'VERANSTALTUNG', 'GUTSCHEIN')),
  bezug        text,
  adrnr        text,
  benutzer_id  uuid references core.users (id) on delete set null,
  name         text,
  betrag       numeric(10,2) not null check (betrag > 0),
  text         text not null,
  daten        jsonb not null default '{}'::jsonb,
  status       text not null default 'NEU' check (status in ('NEU', 'OFFEN', 'BEZAHLT', 'FEHLGESCHLAGEN', 'ABGELAUFEN', 'ABGEBROCHEN')),
  extern_id    text,
  url          text,
  transaktion  text,
  angelegt_am  timestamptz not null default now(),
  geprueft_am  timestamptz,
  bezahlt_am   timestamptz,
  internenr    text,                               -- FI-Buchung der Zahlung
  ergebnis     text,                               -- z. B. „Rechnung 2026_012 bezahlt“, „Gutschein G-2026-004“
  klaerung     text,                               -- bezahlt, aber nicht automatisch verbucht (Grund) – Kassenwart klärt
  geklaert_am  timestamptz,
  geklaert_von text,
  fehler       text
);
create unique index oz_zahlungen_extern on tco.oz_zahlungen (anbieter, extern_id) where extern_id is not null;
create index oz_zahlungen_offen on tco.oz_zahlungen (status) where status in ('NEU', 'OFFEN');
create index oz_zahlungen_bezug on tco.oz_zahlungen (ziel, bezug);
create index oz_zahlungen_adrnr on tco.oz_zahlungen (adrnr);
select core.enable_audit('tco.oz_zahlungen', 'ONLINE_ZAHLUNG', 'id', '', 'geprueft_am');

-- Teilnahmegebühr online bezahlt: Zahlweg ONLINE
alter table tco.soll_forderungen drop constraint if exists soll_forderungen_zahlweg_check;
alter table tco.soll_forderungen add constraint soll_forderungen_zahlweg_check check (zahlweg is null or zahlweg in ('LASTSCHRIFT', 'MANUELL', 'ONLINE'));

-- Rechte: Einstellungen und Übersicht – wer die Stammdaten des Vereins pflegt bzw. die Sollstellung ausführt
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'tco.onlinezahlung:admin' from core.role_permissions where permission = 'tco.stammdaten:edit'
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'tco.onlinezahlung:display' from core.role_permissions where permission in ('tco.stammdaten:edit', 'tco.soll:edit', 'tco.fi:display')
on conflict do nothing;
