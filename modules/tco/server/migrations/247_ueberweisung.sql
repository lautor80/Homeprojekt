-- Überweisungen mit Vier-Augen-Freigabe (App „Überweisungen“, Finanzen): Auszahlungen des Vereins (Erstattungen, Trainerentgelte,
-- Übungsleiter-/Ehrenamtspauschalen …) werden erfasst, von einer ZWEITEN Person freigegeben und als SEPA-Sammelüberweisung
-- (pain.001.001.09) für das Online-Banking ausgegeben. Nach dem Hochladen bei der Bank bestätigt der Kassenwart die Ausführung.
--  status  OFFEN (wartet auf Freigabe) → FREIGEGEBEN → IN_DATEI (in einer Datei, noch nicht bestätigt) → AUSGEFUEHRT;
--          ABGELEHNT (bei der Freigabe, mit Grund) und STORNIERT (vor der Ausführung, mit Grund)
--  art     ERSTATTUNG, TRAINER (Zeitnachweis Jugendtraining), UL (Übungsleiterpauschale), EA (Ehrenamtspauschale), SONSTIGES
--  quelle  HAND oder JT:<adrnr>:<monat> (Zeitnachweis Jugendtraining – wird bei der Ausführung als bezahlt gekennzeichnet)
create table if not exists tco.ueberweisung_lauf (
  id           serial primary key,
  msgid        text not null,
  ausfuehrung  date not null,
  anzahl       int not null,
  summe        numeric(15,2) not null,
  xml          text not null,
  erstellt_von text,
  erstellt_am  timestamptz not null default now(),
  bestaetigt_von text,
  bestaetigt_am  timestamptz
);
select core.enable_audit('tco.ueberweisung_lauf', 'UEBERWEISUNG_LAUF', 'id', '', 'xml');

create table if not exists tco.ueberweisung (
  id             serial primary key,
  status         text not null default 'OFFEN' check (status in ('OFFEN', 'FREIGEGEBEN', 'IN_DATEI', 'AUSGEFUEHRT', 'ABGELEHNT', 'STORNIERT')),
  art            text not null check (art in ('ERSTATTUNG', 'TRAINER', 'UL', 'EA', 'SONSTIGES')),
  adrnr          text,
  empfaenger     text not null,
  iban           text not null,
  bic            text,
  betrag         numeric(15,2) not null check (betrag > 0),
  zweck          text not null default '',
  beleg_id       int,                          -- Paperless-Dokument (Rechnung, Quittung, Zeitnachweis)
  quelle         text not null default 'HAND',
  erfasst_von    uuid,
  erfasst_name   text,
  erfasst_am     timestamptz not null default now(),
  freigabe_von   uuid,
  freigabe_name  text,
  freigabe_am    timestamptz,
  grund          text,                         -- Ablehnung bzw. Storno
  lauf_id        int references tco.ueberweisung_lauf(id),
  ausgefuehrt_am date
);
create index if not exists ueberweisung_status_idx on tco.ueberweisung (status);
-- dieselbe Quelle (z. B. ein Zeitnachweis) nur einmal in Arbeit
create unique index if not exists ueberweisung_quelle_idx on tco.ueberweisung (quelle)
  where quelle <> 'HAND' and status not in ('ABGELEHNT', 'STORNIERT');
select core.enable_audit('tco.ueberweisung', 'UEBERWEISUNG', 'id');
