-- Neue Belege automatisch der schon gebuchten Zahlung zuordnen (Torsten, 23.12.2026, fi/belegauto.ts, docs/tco/fi-belege.md).
-- Vorgabe PROBE: es wird nur festgehalten, was zugeordnet worden wäre.
alter table tco.fi_auto_cfg add column if not exists belege_modus text not null default 'PROBE' check (belege_modus in ('AUS', 'PROBE', 'AN'));

-- Kontrollliste: je Paperless-Beleg ein Eintrag, bis jemand ihn als geprüft abhakt
create table if not exists tco.fi_beleg_auto (
  dok            int primary key,
  internenr      text not null,
  -- Buchung (Zahlung), zu der der Beleg gehört
  datum          date not null,
  betrag         numeric(12, 2) not null,
  buchungstext   text not null default '',
  -- Beleg
  titel          text not null default '',
  korrespondent  text not null default '',
  belegdatum     date,
  -- PROBE sicher, nur festgehalten · VORSCHLAG nur am Betrag erkannt, wartet auf einen Klick · ZUGEORDNET · FEHLER
  status         text not null check (status in ('PROBE', 'VORSCHLAG', 'ZUGEORDNET', 'FEHLER')),
  grund          text not null,
  meldung        text,
  erstellt_am    timestamptz not null default now(),
  geprueft_am    timestamptz,
  geprueft_von   text
);
create index if not exists fi_beleg_auto_offen_idx on tco.fi_beleg_auto (datum) where geprueft_am is null;
