-- Zahlungslauf mit Freigabe (Konzept 21.12.2026, docs/tco/konzept-zahlungslauf-erechnung-pauschalen.md):
-- offene Auszahlungen (Trainerentgelte aus der Abrechnung Jugendtraining, Erstattungen an Einreicher aus den FI-Belegen,
-- freie Positionen) zu einem Lauf zusammenstellen, nach Regeln freigeben lassen und als SEPA-Überweisungsdatei (pain.001)
-- für das Online-Banking herunterladen. Nach der Ausführung werden die Quellen als bezahlt gekennzeichnet.
--
-- Einstellungen (eine Zeile):
--  freigabe_aktiv     Vier-Augen-Prinzip für Menschen einschaltbar (Standard aus)
--  grenze_position    Positionen bis zu diesem Betrag brauchen keine Freigabe (null = jede Position)
--  grenze_lauf        Läufe bis zu dieser Summe brauchen keine Freigabe (null = keine Laufgrenze)
--  freigabefrei       Quellen ohne Freigabe, z. B. {JT} = Jugendtraining
--  ul_grenze / ea_grenze   Jahresgrenzen Übungsleiter- (§ 3 Nr. 26 EStG) und Ehrenamtspauschale (§ 3 Nr. 26a EStG)
--  warnung_prozent    ab diesem Anteil der Jahresgrenze ein Hinweis im Zahlungslauf
-- Für Läufe, die über einen API-Schlüssel (Claude/MCP) angelegt wurden, ist die Freigabe durch einen Menschen immer
-- Pflicht – fest im Server, keine Einstellung.
create table if not exists tco.zahlungslauf_cfg (
  id               int primary key default 1 check (id = 1),
  freigabe_aktiv   boolean not null default false,
  grenze_position  numeric(12, 2),
  grenze_lauf      numeric(12, 2),
  freigabefrei     text[] not null default '{JT}',
  ul_grenze        numeric(12, 2) not null default 3300,
  ea_grenze        numeric(12, 2) not null default 960,
  warnung_prozent  int not null default 80 check (warnung_prozent between 1 and 100),
  geaendert_von    text,
  geaendert_am     timestamp
);
insert into tco.zahlungslauf_cfg (id) values (1) on conflict do nothing;
select core.enable_audit('tco.zahlungslauf_cfg', 'ZAHLUNGSLAUF_CFG', 'id');

-- Status: FREIGABE_OFFEN → FREIGEGEBEN → EXPORTIERT → AUSGEFUEHRT; STORNIERT bis vor AUSGEFUEHRT
create table if not exists tco.zahlungslaeufe (
  id                 serial primary key,
  status             text not null check (status in ('FREIGABE_OFFEN', 'FREIGEGEBEN', 'EXPORTIERT', 'AUSGEFUEHRT', 'STORNIERT')),
  ausfuehrung_am     date not null,
  bezeichnung        text,
  summe              numeric(12, 2) not null default 0,
  freigabe_noetig    boolean not null default false,
  freigabe_grund     text,
  erstellt_von       text not null,
  erstellt_von_id    uuid,
  erstellt_ueber     text not null default 'PORTAL' check (erstellt_ueber in ('PORTAL', 'CLAUDE')),
  erstellt_am        timestamp not null default now(),
  freigegeben_von    text,
  freigegeben_von_id uuid,
  freigegeben_am     timestamp,
  exportiert_von     text,
  exportiert_am      timestamp,
  xml                text,
  ausgefuehrt_von    text,
  ausgefuehrt_am     timestamp,
  storniert_von      text,
  storniert_am       timestamp,
  storno_grund       text
);
select core.enable_audit('tco.zahlungslaeufe', 'ZAHLUNGSLAUF', 'id');

-- quelle: JT (ref = adrnr|JJJJMM), BELEG (ref = Paperless-Dokument), FREI (ref = laufende Nummer)
create table if not exists tco.zahlungslauf_positionen (
  id               serial primary key,
  lauf_id          int not null references tco.zahlungslaeufe (id) on delete cascade,
  quelle           text not null check (quelle in ('JT', 'BELEG', 'FREI')),
  quelle_ref       text not null,
  adrnr            text,
  empfaenger       text not null,
  iban             text not null,
  bic              text,
  betrag           numeric(12, 2) not null check (betrag > 0),
  zweck            text not null,
  verguetungsart   text,
  freigabe_noetig  boolean not null default false,
  hinweis          text
);
create index if not exists zahlungslauf_pos_quelle_idx on tco.zahlungslauf_positionen (quelle, quelle_ref);
select core.enable_audit('tco.zahlungslauf_positionen', 'ZAHLUNGSLAUF', 'lauf_id');

-- Vergütungsart je Trainer: UL = Übungsleiterpauschale, EA = Ehrenamtspauschale, GUTSCHRIFT (Abrechnung durch den Verein),
-- RECHNUNG (schreibt selbst); leer = nicht festgelegt. Grundlage der Warnung vor der Jahresgrenze.
alter table tco.mitgliedera add column if not exists verguetungsart text
  check (verguetungsart in ('UL', 'EA', 'GUTSCHRIFT', 'RECHNUNG'));
