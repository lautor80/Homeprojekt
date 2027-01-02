-- Versorgungsverträge an den Zählern des Vereins (02.01.2027, Torsten: „ähnlich der Vermietung, beide sollen die gleichen
-- Funktionen erhalten“): je Zähler ein Liefervertrag mit Laufzeit, Kündigungsfrist, Preisen ab Stichtag, Angeboten, Anlagen und
-- Online-Zugang. Gleicher Aufbau wie miete.versorgung (Pflege gemeinsam in server/src/versorgung), ohne Kostenart der Nebenkosten.
create table tco.versorgung (
  id                     serial primary key,
  zaehler_id             integer not null references tco.zaehler(id),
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
  verbrauch_plan         numeric(12,3),                                                           -- geplanter Jahresverbrauch (Verbrauchseinheit)
  notiz                  text,
  zugang_url             text,                                                                    -- Kundenportal des Versorgers
  zugang_benutzer        text,
  zugang_passwort        text,                                                                    -- verschlüsselt, nur auf Abruf
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  check (ende is null or ende >= beginn)
);
create index on tco.versorgung (zaehler_id);
create trigger versorgung_touch before update on tco.versorgung for each row execute function core.touch_updated_at();
select core.enable_audit('tco.versorgung', 'ZAEHLERVERTRAG', 'id', 'zugang_passwort', 'updated_at');

-- Preise ab Stichtag (Preisänderung = neue Zeile): Arbeitspreis brutto in Cent je Verbrauchseinheit (kWh, m³, l), Grundpreis und
-- Abschlag brutto in €/Monat
create table tco.versorgung_preise (
  id            serial primary key,
  versorgung_id integer not null references tco.versorgung(id) on delete cascade,
  gueltig_ab    date not null,
  arbeitspreis  numeric(10,4) not null check (arbeitspreis >= 0),
  grundpreis    numeric(10,2) not null default 0 check (grundpreis >= 0),
  abschlag      numeric(10,2) check (abschlag >= 0),
  unique (versorgung_id, gueltig_ab)
);
select core.enable_audit('tco.versorgung_preise', 'ZAEHLERVERTRAG', 'versorgung_id');

-- Anlagen (Vertrag, Preisänderung, Kündigung): Datei in Paperless, das Portal speichert nur die Verknüpfung; oder ein Link
create table tco.versorgung_anlagen (
  id            serial primary key,
  versorgung_id integer not null references tco.versorgung(id) on delete cascade,
  dateiname     text not null,
  url           text,
  groesse       integer,
  paperless_id  integer,
  ablage_fehler text,
  erstellt_von  text,
  erstellt_am   timestamptz not null default now()
);
select core.enable_audit('tco.versorgung_anlagen', 'ZAEHLERVERTRAG', 'versorgung_id', '', 'erstellt_am');

-- Rechte: wer die Zähler sieht, sieht auch die Verträge; wer die Zähler (mit Preisen) pflegt, pflegt auch die Verträge
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'tco.versorgung:display' from core.role_permissions where permission = 'tco.zaehler:display'
on conflict do nothing;
insert into core.role_permissions (role_id, permission)
select distinct role_id, 'tco.versorgung:edit' from core.role_permissions where permission = 'tco.zaehler:admin'
on conflict do nothing;
