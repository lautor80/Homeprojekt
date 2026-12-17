-- Generalversammlung: Blockwahl des Vorstands (Issue #806, 17.12.2026). Der Wahlvorschlag (je Amt eine Person) entsteht in der
-- Versammlung, vorbelegt mit den bisherigen Amtsinhabern aus der Vorstandsgruppe. Gewählt wird der ganze Vorstand in einem
-- Wahlgang (Beschluss am Tagesordnungspunkt „Neuwahlen“, per Handzeichen oder QR-Code); auf Verlangen wird ein Amt aus dem
-- Block genommen und einzeln gewählt. Nach der Wahl werden die Gewählten in die Vorstandsgruppe übernommen.
create table if not exists tco.vs_wahl (
  id              serial primary key,
  sitzung_id      int  not null unique references tco.vs_sitzungen (id) on delete cascade,
  top_id          int  references tco.vs_tops (id) on delete set null,
  status          text not null default 'ENTWURF' check (status in ('ENTWURF', 'ABSTIMMUNG', 'UEBERNOMMEN')),
  wahlleiter      text,
  eintrag_id      int  references tco.vs_eintraege (id) on delete set null,   -- Beschluss „Blockwahl“
  uebernommen_am  timestamptz,
  uebernommen_von text,
  angelegt_am     timestamptz not null default now(),
  angelegt_von    text
);
select core.enable_audit('tco.vs_wahl', 'VS_SITZUNG', 'sitzung_id');

create table if not exists tco.vs_wahl_amt (
  id           serial primary key,
  wahl_id      int  not null references tco.vs_wahl (id) on delete cascade,
  pos          int  not null default 0,
  amt          text not null,
  adrnr        text,                     -- vorgeschlagene Person (leer = unbesetzt)
  name         text,
  bisher_adrnr text,                     -- bisheriger Amtsinhaber (Vorbelegung)
  bisher_name  text,
  einzel       boolean not null default false,   -- auf Verlangen aus dem Block genommen
  eintrag_id   int  references tco.vs_eintraege (id) on delete set null,   -- Beschluss der Einzelwahl
  angenommen   boolean not null default false,  -- „nimmt die Wahl an“
  annahme_text text                               -- z. B. „schriftlich erklärt“
);
create index if not exists vs_wahl_amt_idx on tco.vs_wahl_amt (wahl_id, pos, id);
select core.enable_audit('tco.vs_wahl_amt', 'VS_SITZUNG', 'wahl_id,id');
