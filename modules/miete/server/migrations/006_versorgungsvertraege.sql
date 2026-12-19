-- Versorgungsverträge (19.12.2026, Torsten): je Zähler ein Liefervertrag (Strom, Wärmepumpe) mit Laufzeit, Kündigungsfrist,
-- Preisgarantie, Bonus und zeitabhängigen Preisen. Die Kosten werden aus Verbrauch (Ablesungen) × Preis berechnet und mit
-- hinterlegter Kostenart direkt in Übersicht und Nebenkostenabrechnung übernommen – Belege derselben Kostenart im
-- Vertragszeitraum werden dann ersetzt. Angebote (Status „angebot“) zählen nur im Tarifvergleich.
create table miete.versorgung (
  id                     serial primary key,
  zaehler_id             integer not null references miete.zaehler(id),
  kostenart_id           integer references miete.kostenarten(id),  -- null = nur Auswertung, nicht in die Nebenkosten
  status                 text not null default 'aktiv' check (status in ('angebot', 'aktiv', 'gekuendigt', 'beendet')),
  anbieter               text not null,
  tarif                  text,
  vertragsnummer         text,
  kundennummer           text,
  marktlokation          text,
  beginn                 date not null,
  ende                   date,
  mindestlaufzeit_monate integer not null default 0 check (mindestlaufzeit_monate between 0 and 120),
  frist_wert             integer not null default 1 check (frist_wert between 0 and 365),
  frist_einheit          text not null default 'monate' check (frist_einheit in ('tage', 'wochen', 'monate')),
  verlaengerung_monate   integer not null default 0 check (verlaengerung_monate between 0 and 60),  -- 0 = danach jederzeit kündbar
  preisgarantie_bis      date,
  bonus                  numeric(10,2) not null default 0 check (bonus >= 0),                     -- wird auf die ersten 12 Monate verteilt
  vorkasse               boolean not null default false,
  notiz                  text,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  check (ende is null or ende >= beginn)
);
create index on miete.versorgung (zaehler_id);
create trigger versorgung_touch before update on miete.versorgung for each row execute function core.touch_updated_at();
select core.enable_audit('miete.versorgung', 'VERSORGUNG', 'id', '', 'updated_at');

-- Preise ab Stichtag (Preisänderung = neue Zeile): Arbeitspreis brutto in ct/kWh, Grundpreis und Abschlag brutto in €/Monat
create table miete.versorgung_preise (
  id            serial primary key,
  versorgung_id integer not null references miete.versorgung(id) on delete cascade,
  gueltig_ab    date not null,
  arbeitspreis  numeric(8,4) not null check (arbeitspreis >= 0),
  grundpreis    numeric(10,2) not null default 0 check (grundpreis >= 0),
  abschlag      numeric(10,2) check (abschlag >= 0),
  unique (versorgung_id, gueltig_ab)
);
select core.enable_audit('miete.versorgung_preise', 'VERSORGUNG', 'versorgung_id');

-- Anlagen (Vertrag, Preisänderung, Kündigung): Datei in Paperless, das Portal speichert nur die Verknüpfung; oder ein Link
create table miete.versorgung_anlagen (
  id            serial primary key,
  versorgung_id integer not null references miete.versorgung(id) on delete cascade,
  dateiname     text not null,
  url           text,
  groesse       integer,
  paperless_id  integer,
  ablage_fehler text,
  erstellt_von  text,
  erstellt_am   timestamptz not null default now()
);
select core.enable_audit('miete.versorgung_anlagen', 'VERSORGUNG', 'versorgung_id', '', 'erstellt_am');

-- Rechte: wer Zähler sieht bzw. pflegt, sieht bzw. pflegt auch die Versorgungsverträge (einschränkbar in der Rollenpflege)
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'miete.versorgung:display' from core.role_permissions where permission = 'miete.zaehler:display'
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'miete.versorgung:edit' from core.role_permissions where permission = 'miete.zaehler:edit'
on conflict do nothing;
