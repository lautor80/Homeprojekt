-- Bankanbindung über FinTS (22.12.2026, docs/tco/bankabruf.md): Umsätze automatisch abrufen, PDF-Kontoauszüge nach
-- Paperless, SEPA-Sammelaufträge aus Zahlungslauf und Sollstellung an die Bank senden.
-- Zugangsdaten (Adresse, BLZ, Anmeldename, PIN verschlüsselt, Produkt-ID) stehen in core.verbindungen („tco.bank1“,
-- „tco.bank2“, Administration → Schnittstellen → Bank (FinTS)). Die Zuordnung FI-Konto ↔ IBAN bleibt tco.fibankiban.

-- Stand je Bankzugang: Kundensystem-ID, Bank-/Userparameter (TAN-Verfahren, Konten), gewähltes Verfahren und Medium
create table if not exists tco.bank_zugang (
  verbindung     text primary key,
  system_id      text not null default '0',
  parameter      jsonb not null default '{}',
  tan_verfahren  text,
  tan_medium     text,
  eingerichtet_am timestamp,
  -- letzte erfolgreiche starke Kundenauthentifizierung (TAN/Freigabe beim Anmelden); Banken fragen sie alle 90–180 Tage ab
  sca_am         timestamp,
  letzter_abruf  timestamp,
  letzter_fehler text,
  geaendert_von  text,
  geaendert_am   timestamp
);
select core.enable_audit('tco.bank_zugang', 'BANK_ZUGANG', 'verbindung', '', 'parameter,letzter_abruf,letzter_fehler,sca_am,geaendert_am');

-- Eingang: abgerufene, gebuchte Umsätze je Konto – der Bankimport liest sie statt einer Datei. Ob ein Umsatz schon als
-- FI-Beleg gebucht ist, entscheidet wie bei der Datei der Abgleich mit den Buchungen; hier wird nichts gelöscht.
create table if not exists tco.bank_umsatz (
  id            bigserial primary key,
  iban          text not null,
  datum         date not null,
  valuta        date,
  betrag        numeric(12, 2) not null,
  name          text not null default '',
  partner_iban  text,
  zweck         text not null default '',
  buchungstext  text not null default '',
  bank_ref      text,
  -- Dublettenschlüssel: Bankreferenz bzw. Datum/Betrag/Name/Zweck (wie beim Zusammenführen mehrerer Dateien)
  schluessel    text not null,
  format        text not null check (format in ('CAMT', 'MT940')),
  abgerufen_am  timestamp not null default now(),
  unique (iban, schluessel)
);
create index if not exists bank_umsatz_iban_datum_idx on tco.bank_umsatz (iban, datum);

-- PDF-Kontoauszüge, die per FinTS geholt und in Paperless abgelegt wurden
create table if not exists tco.bank_auszug (
  id            bigserial primary key,
  iban          text not null,
  jahr          int,
  nummer        int,
  von           date,
  bis           date,
  doc_id        int,
  datei         text not null,
  sha256        text not null,
  abgerufen_am  timestamp not null default now(),
  unique (iban, sha256)
);

-- Aufträge an die Bank (Sammelüberweisung, Sammellastschrift): wer, was, Ergebnis der Empfängerüberprüfung, Antwort
create table if not exists tco.bank_auftrag (
  id            bigserial primary key,
  verbindung    text not null,
  art           text not null check (art in ('UEBERWEISUNG', 'LASTSCHRIFT')),
  quelle        text not null check (quelle in ('ZAHLUNGSLAUF', 'SOLL')),
  quelle_ref    text not null,
  teil          int not null default 1,
  iban          text not null,
  betrag        numeric(12, 2) not null,
  anzahl        int not null,
  status        text not null check (status in ('GESENDET', 'ABGELEHNT', 'ABGEBROCHEN')),
  vop           jsonb,
  meldung       text,
  gesendet_von  text not null,
  gesendet_am   timestamp not null default now()
);
create index if not exists bank_auftrag_quelle_idx on tco.bank_auftrag (quelle, quelle_ref);
select core.enable_audit('tco.bank_auftrag', 'BANK_AUFTRAG', 'id');

-- letzter Kontostand je Konto laut Bank (Schlusssaldo der camt-/MT940-Daten bzw. Saldenabfrage) – für die Differenz im Bankimport
create table if not exists tco.bank_saldo (
  iban          text primary key,
  betrag        numeric(12, 2) not null,
  datum         date not null,
  abgerufen_am  timestamp not null default now()
);
