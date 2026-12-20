-- Kontenfindung als eine Pflegestelle (20.12.2026): Konten, die bisher fest im Code standen oder fehlten, stehen hier und
-- werden im Kapitel Einstellungen → Kontenfindung gepflegt (fi/kontenfindung.ts). Die übrigen Zeilen der Kontenfindung
-- bleiben in ihren Einstellungen (Verzehr, Gutscheine, Online-Zahlung …) – das Kapitel schreibt dorthin, ohne Kopie.
--  PLATZ_ERLOES   Erlöskonto der Hallenrechnung, wenn am Produkt keines gepflegt ist (bisher fest 8003)
--  THEKE_KARTE    Erlös der Kartenzahlungen an der Theke im SumUp-Auszahlungsbeleg (Getränke, bisher fest 8005)
--  SUMUP_GEBUEHR  SumUp-Gebühren (Kosten des Geldverkehrs, bisher fest 4970)
--  TEILNAHME      Teilnahmegebühren, wenn die Veranstaltung kein eigenes Erlöskonto hat (bisher keins)
create table if not exists tco.fi_kontenfindung (
  schluessel    text primary key,
  konto         text,
  geaendert_am  timestamptz not null default now(),
  geaendert_von text
);
insert into tco.fi_kontenfindung (schluessel, konto) values
  ('PLATZ_ERLOES', '8003'), ('THEKE_KARTE', '8005'), ('SUMUP_GEBUEHR', '4970'), ('TEILNAHME', null)
on conflict do nothing;
select core.enable_audit('tco.fi_kontenfindung', 'FI_KONTENFINDUNG', 'schluessel', '', 'geaendert_am,geaendert_von');

-- SumUp-Auszahlungen (Payouts-API, GET /v1.0/merchants/{code}/payouts): je Transaktion eine Zeile mit Betrag und Gebühr und
-- dem Tag, an dem SumUp sie aufs Bankkonto überwiesen hat. Abgeholt mit den Transaktionen (Job „SumUp-Zahlungen abholen“).
-- Damit zeigt die App Zahlungen Gebühr und Netto je Zahlung, und der Bankimport teilt die Sammelgutschrift auf.
create table if not exists tco.su_auszahlungen (
  id           text primary key,                  -- Kennung des Eintrags bei SumUp
  typ          text not null,                     -- PAYOUT, REFUND_DEDUCTION, CHARGE_BACK_DEDUCTION, DD_RETURN_DEDUCTION, BALANCE_DEDUCTION
  code         text,                              -- Transaktionscode der Zahlung (su_transaktionen.code)
  datum        date not null,                     -- Tag der Auszahlung
  betrag       numeric(15,2) not null,
  gebuehr      numeric(15,2) not null default 0,
  waehrung     text not null default 'EUR',
  status       text not null default '',
  referenz     text,
  abgeholt_am  timestamptz not null default now()
);
create index if not exists su_auszahlungen_datum on tco.su_auszahlungen (datum);
create index if not exists su_auszahlungen_code on tco.su_auszahlungen (code) where code is not null;
