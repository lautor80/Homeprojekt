-- Issue 680: Sammelversand der Hallenrechnungen als Job (docs/tco/hallenabrechnung.md, Abschnitt „Sammelversand als Job“).
-- Parameter stehen bei den Vereinseinstellungen (Einstellungen → TC Oberthal → Tennishalle → Rechnungsversand), nicht am Job:
-- Mindestbetrag je Empfänger, Probelauf („nur prüfen“ – Vorgabe an, damit der erste Lauf nichts verschickt) und der Absender
-- (Adresse eines in der Anbindung „E-Mail-Versand“ gepflegten Absenders; leer = der Job versendet nichts).
alter table tco.verein
  add column if not exists halle_versand_mindestbetrag numeric(10, 2) not null default 20 check (halle_versand_mindestbetrag >= 0),
  add column if not exists halle_versand_pruefen boolean not null default true,
  add column if not exists halle_versand_absender text not null default '',
  -- Altersgrenze: liegt die älteste offene Rechnung eines Empfängers so viele Wochen zurück, wird auch unter dem
  -- Mindestbetrag versendet (0 = aus) – sonst blieben Kleinbeträge liegen, wenn jemand nicht mehr bucht
  add column if not exists halle_versand_wochen int not null default 0 check (halle_versand_wochen between 0 and 104);

-- Sperre je Kunde: „nie automatisch versenden“ – der Job lässt diese Empfänger aus, der Dialog Sammelversand und der
-- Einzelversand bleiben möglich. adrnr = Mitglied oder Kunde (99…), wie tco.rgkopf.adrnr.
create table if not exists tco.halle_versand_sperre (
  adrnr        text primary key,
  name         text not null default '',
  grund        text not null default '',
  gesperrt_am  timestamptz not null default now(),
  gesperrt_von text
);
select core.enable_audit('tco.halle_versand_sperre', 'HALLE_VERSANDSPERRE', 'adrnr', '', 'gesperrt_am,gesperrt_von');
