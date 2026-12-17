-- Vorkasse für Erstkunden in „Platz buchen“ (Issue #558, 17.12.2026): Hallenstunden von Hallennutzern ohne Mitgliedschaft
-- (wahlweise nur bis zur ersten bezahlten Hallenrechnung) gelten erst, wenn sie online bezahlt sind oder der Kassenwart den
-- Zahlungseingang bestätigt. Bis dahin ist die Stunde vorläufig reserviert; nach Ablauf der Frist gibt der Job sie wieder frei.

-- Einstellungen: Administration → Einstellungen → Finanzen → Online-Zahlung
alter table tco.oz_cfg add column if not exists vorkasse text not null default 'AUS'
  check (vorkasse in ('AUS', 'ERSTKUNDEN', 'EXTERN'));
alter table tco.oz_cfg add column if not exists vorkasse_minuten int not null default 30
  check (vorkasse_minuten between 10 and 1440);

-- neues Ziel der Online-Zahlung: eine vorläufige Hallenbuchung (bezug = BID)
alter table tco.oz_zahlungen drop constraint if exists oz_zahlungen_ziel_check;
alter table tco.oz_zahlungen add constraint oz_zahlungen_ziel_check check (ziel in ('RECHNUNG', 'VERANSTALTUNG', 'GUTSCHEIN', 'BUCHUNG'));

-- je Buchung höchstens eine Vorkasse
create table tco.platz_vorkasse (
  bid           text primary key,
  datum         date not null,
  adrnr         text not null,
  benutzer_id   uuid references core.users (id) on delete set null,
  kunde         text not null,                    -- Name wie in tco.bookings.kunde (Rechnungsempfänger)
  betrag        numeric(10,2) not null check (betrag > 0),
  status        text not null default 'OFFEN'
                check (status in ('OFFEN', 'BEZAHLT', 'BESTAETIGT', 'VERFALLEN', 'STORNIERT')),
  frist         timestamptz not null,             -- bis dahin bezahlen, sonst wird die Stunde wieder frei
  angelegt_am   timestamptz not null default now(),
  erledigt_am   timestamptz,
  erledigt_von  text,
  oz_id         bigint references tco.oz_zahlungen (id) on delete set null,   -- Online-Zahlung, die sie bezahlt hat
  rgnr_txt      text,                              -- Rechnung, die bei der Zahlung entstand
  bemerkung     text
);
create index platz_vorkasse_offen on tco.platz_vorkasse (frist) where status = 'OFFEN';
create index platz_vorkasse_adrnr on tco.platz_vorkasse (adrnr);
select core.enable_audit('tco.platz_vorkasse', 'PLATZ_VORKASSE', 'bid');
