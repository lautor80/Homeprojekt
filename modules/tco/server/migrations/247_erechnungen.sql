-- E-Rechnungen im Dokumenteneingang (XRechnung als XML, ZUGFeRD/Factur-X als PDF mit eingebetteter XML)
-- Der Dokumenteneingang erkennt sie je Anhang, liest die Rechnungsdaten und merkt sie hier vor; offene Rechnungen mit
-- Bankverbindung bietet der Zahlungslauf als Quelle „RECHNUNG“ an.
create table if not exists tco.erechnungen (
  id                bigserial primary key,
  vorgang_id        bigint references tco.eing_vorgaenge(id) on delete set null,
  dokument_id       bigint references tco.eing_dokumente(id) on delete set null,
  datei             text not null,
  format            text not null check (format in ('CII', 'UBL')),
  quelle            text not null check (quelle in ('xml', 'pdf')),
  art               text not null default 'Rechnung',
  nummer            text not null,
  rechnungsdatum    date,
  faellig_am        date,
  lieferant         text not null,
  lieferant_ustid   text,
  waehrung          text not null default 'EUR',
  netto             numeric(12,2),
  steuer            numeric(12,2),
  zahlbetrag        numeric(12,2),
  iban              text,
  bic               text,
  kontoinhaber      text,
  verwendungszweck  text,
  daten             jsonb not null,
  xml               text not null,
  -- OFFEN: zu zahlen · BEZAHLT: im Zahlungslauf ausgeführt oder von Hand erledigt · IGNORIERT: wird nicht über das Portal bezahlt
  status            text not null default 'OFFEN' check (status in ('OFFEN', 'BEZAHLT', 'IGNORIERT')),
  status_grund      text,
  status_von        text,
  status_am         timestamp,
  eingegangen_am    timestamp not null default now()
);
create unique index if not exists erechnungen_doppelt_idx on tco.erechnungen (lower(lieferant), nummer, coalesce(rechnungsdatum, '1900-01-01'));
create index if not exists erechnungen_status_idx on tco.erechnungen (status);
select core.enable_audit('tco.erechnungen', 'ERECHNUNG', 'id');

alter table tco.zahlungslauf_positionen drop constraint if exists zahlungslauf_positionen_quelle_check;
alter table tco.zahlungslauf_positionen add constraint zahlungslauf_positionen_quelle_check check (quelle in ('JT', 'BELEG', 'FREI', 'RECHNUNG'));
