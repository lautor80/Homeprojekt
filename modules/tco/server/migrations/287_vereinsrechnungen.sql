-- Zahlung durch Verein (31.12.2026): Lieferantenrechnungen (PDF, Scan, Foto) in Paperless mit der Folgeaktion „Zahlung durch Verein“
-- bezahlt der Zahlungslauf (Quelle VEREIN). Die Rechnung selbst liegt nur in Paperless; hier stehen die von einem Menschen
-- geprüften Zahlungsdaten. Ohne geprüfte Daten lässt sich eine Rechnung nicht in einen Lauf übernehmen.
create table if not exists tco.vereinsrechnungen (
  -- Paperless-Dokument; negativ = Überweisung ohne Beleg, von Hand erfasst (Nummer aus der Sequenz)
  doc_id        int primary key,
  lieferant     text not null default '',
  rechnungsnr   text,
  empfaenger    text,
  iban          text,
  bic           text,
  betrag        numeric(12, 2) check (betrag > 0),
  zweck         text,
  -- GEPRUEFT: darf in einen Lauf · BEZAHLT: im Zahlungslauf ausgeführt oder von Hand erledigt · IGNORIERT: wird nicht überwiesen
  status        text not null check (status in ('GEPRUEFT', 'BEZAHLT', 'IGNORIERT')),
  status_grund  text,
  status_von    text not null,
  status_am     timestamp not null default now(),
  geprueft_von  text,
  geprueft_am   timestamp,
  check (status <> 'GEPRUEFT' or (empfaenger is not null and iban is not null and betrag is not null and zweck is not null))
);
create sequence if not exists tco.vereinsrechnungen_ohne_beleg;
select core.enable_audit('tco.vereinsrechnungen', 'VEREINSRECHNUNG', 'doc_id');

alter table tco.zahlungslauf_positionen drop constraint if exists zahlungslauf_positionen_quelle_check;
alter table tco.zahlungslauf_positionen add constraint zahlungslauf_positionen_quelle_check check (quelle in ('JT', 'BELEG', 'FREI', 'RECHNUNG', 'VEREIN'));
