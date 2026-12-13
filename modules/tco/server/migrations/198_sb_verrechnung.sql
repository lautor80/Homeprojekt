-- Kontrolle Winterhallenrunde (docs/tco/winterhallenrunde-kontrolle.md): je Spieltag und eingesetztem Spieler festhalten,
-- auf welcher Rechnungsposition der Einsatz abgerechnet wurde – oder dass er bewusst ausgelassen wurde. Bisher stand nur am
-- Spieltag, dass er verrechnet ist (sb_spieltage.verrechnet_am); ältere Abrechnungen ordnet der Bericht über den
-- Positionstext „Spielbericht <Datum> <Heim> - <Gast>“ zu.
create table if not exists tco.sb_verrechnung (
  id            bigint generated always as identity primary key,
  spieltag_id   int not null references tco.sb_spieltage (id) on delete cascade,
  -- Schlüssel des Spielers im Spielbericht (id:<nuLiga-ID-Nr.> bzw. n:<name>, spielerKey in halle/spieltag-anteile.ts)
  spieler_key   text not null,
  spieler       text not null,
  -- A = abgerechnet (rgnr_txt/rgpos), X = ausgelassen (grund)
  stand         text not null check (stand in ('A', 'X')),
  -- abgerechnete Person (Mitglied oder Kunde) und – falls abweichend – ihr Hauptzahler, auf dessen Rechnung die Position steht
  adrnr         text,
  zahler_adrnr  text,
  rgnr_txt      text,
  rgpos         int,
  betrag        numeric(15, 2),
  grund         text,
  angelegt_am   timestamptz not null default now(),
  angelegt_von  text,
  unique (spieltag_id, spieler_key)
);
create index if not exists sb_verrechnung_rg on tco.sb_verrechnung (rgnr_txt);
select core.enable_audit('tco.sb_verrechnung', 'SPIELBERICHT', 'spieltag_id', '', 'angelegt_am');
