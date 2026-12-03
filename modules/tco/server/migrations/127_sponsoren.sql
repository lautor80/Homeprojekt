-- Sponsoren und Bandenwerbung (Finanzen → Sponsoren): Sponsoren mit ihren Verträgen (Bande, Trikot, Anzeige, Sachleistung …),
-- Laufzeit mit automatischer Verlängerung und Kündigungsfrist, dazu je Vertrag und Jahr eine Merkliste „abgerechnet am / bezahlt am“.
-- Die Merkliste ist reine Notiz: Es entsteht keine Rechnung, keine Sollstellung und kein FI-Beleg.
create table tco.spo_sponsoren (
  id              bigserial primary key,
  name            text not null,                   -- Name bzw. Firma
  ansprechpartner text not null default '',
  strasse         text not null default '',
  plz             text not null default '',
  ort             text not null default '',
  telefon         text not null default '',
  email           text not null default '',
  notiz           text not null default '',
  aktiv           boolean not null default true,
  adrnr           text,                            -- optional: Adressnummer eines Mitglieds (tco.mitglieder), ohne Fremdschlüssel wie überall im Modul
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  geaendert_von   text
);
create index spo_sponsoren_name on tco.spo_sponsoren (lower(name));
select core.enable_audit('tco.spo_sponsoren', 'SPONSOR', 'id', '', 'created_at,updated_at,geaendert_von');

create table tco.spo_vertraege (
  id                      bigserial primary key,
  sponsor_id              bigint not null references tco.spo_sponsoren (id),
  art                     text not null check (art in ('BANDE', 'TRIKOT', 'ANZEIGE', 'SACHLEISTUNG', 'SONSTIGES')),
  bezeichnung             text not null,           -- z. B. „Bande Platz 2, 3 m“
  betrag                  numeric(10,2) not null default 0 check (betrag >= 0),  -- je Jahr
  beginn                  date not null,
  ende                    date,                    -- letzter Tag der Laufzeit; null = unbefristet
  verlaengerung_monate    integer not null default 0 check (verlaengerung_monate between 0 and 120),   -- 0 = keine automatische Verlängerung
  kuendigungsfrist_monate integer not null default 0 check (kuendigungsfrist_monate between 0 and 36),
  abrechnungsmonat        integer not null default 1 check (abrechnungsmonat between 1 and 12),          -- Monat, in dem die Jahresrechnung fällig ist
  status                  text not null default 'AKTIV' check (status in ('AKTIV', 'GEKUENDIGT', 'BEENDET')),
  notiz                   text not null default '',
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  geaendert_von           text,
  check (ende is null or ende >= beginn),
  check (status = 'AKTIV' or ende is not null)     -- gekündigt/beendet nur mit Enddatum
);
create index spo_vertraege_sponsor on tco.spo_vertraege (sponsor_id);
select core.enable_audit('tco.spo_vertraege', 'SPO_VERTRAG', 'id', '', 'created_at,updated_at,geaendert_von');

-- Merkliste je Vertrag und Jahr – von Hand gepflegt
create table tco.spo_abrechnung (
  vertrag_id     bigint not null references tco.spo_vertraege (id) on delete cascade,
  jahr           integer not null check (jahr between 2000 and 2200),
  abgerechnet_am date,
  bezahlt_am     date,
  notiz          text not null default '',         -- z. B. Rechnungsnummer
  updated_at     timestamptz not null default now(),
  geaendert_von  text,
  primary key (vertrag_id, jahr)
);
select core.enable_audit('tco.spo_abrechnung', 'SPO_ABRECHNUNG', 'vertrag_id,jahr', '', 'updated_at,geaendert_von');

-- Rechte: ansehen, wer Vorstandssitzungen oder die Einnahmen und Ausgaben ansieht; pflegen, wer Vorstandssitzungen protokolliert
-- oder in FI bucht (Kassenwart). Der Verein kann beides in der Rollenpflege ändern.
insert into core.role_permissions (role_id, permission)
select distinct rp.role_id, 'tco.sponsoren:display' from core.role_permissions rp
 where rp.permission in ('tco.vorstand:display', 'tco.vorstand:edit', 'tco.finanz:display', 'tco.fi:buchen')
union
select distinct rp.role_id, 'tco.sponsoren:edit' from core.role_permissions rp
 where rp.permission in ('tco.vorstand:edit', 'tco.fi:buchen')
on conflict do nothing;
