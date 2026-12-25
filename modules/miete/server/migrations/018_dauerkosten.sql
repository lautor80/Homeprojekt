-- Wiederkehrende Kosten (25.12.2026, „Alles an einem Ort“, Stufe 2): Verträge ohne Zähler (Versicherung, Internet, Wartung) und
-- Bescheide (Grundsteuer, Müllabfuhr). Einmal anlegen, das Portal rechnet sie tageweise in Übersicht und Abrechnung ein – ohne
-- gebuchte Zeilen. Ein zugeordneter Beleg (`kosten.dauerkosten_id`) ersetzt den berechneten Betrag in seinem Leistungszeitraum.
create table miete.dauerkosten (
  id                     serial primary key,
  objekt_id              integer not null references miete.objekt(id),
  kostenart_id           integer not null references miete.kostenarten(id),
  einheit_id             integer references miete.einheiten(id),
  bezeichnung            text not null,
  anbieter               text,
  vertragsnummer         text,
  geschaetzt             boolean not null default false,   -- true: Rechnung folgt, Betrag nur bis dahin (sperrt das Festschreiben)
  rhythmus               integer not null default 12 check (rhythmus in (1, 3, 6, 12)),   -- Betrag gilt je … Monate
  beginn                 date not null,
  ende                   date,
  kuendbar               boolean not null default false,   -- Vertrag mit Kündigungsfrist (Bescheide haben keine)
  mindestlaufzeit_monate integer not null default 0 check (mindestlaufzeit_monate between 0 and 120),
  frist_wert             integer not null default 3 check (frist_wert between 0 and 365),
  frist_einheit          text not null default 'monate' check (frist_einheit in ('tage', 'wochen', 'monate')),
  verlaengerung_monate   integer not null default 12 check (verlaengerung_monate between 0 and 60),
  notiz                  text,
  updated_at             timestamptz not null default now(),
  check (ende is null or ende >= beginn)
);
create index on miete.dauerkosten (objekt_id);
create trigger dauerkosten_touch before update on miete.dauerkosten for each row execute function core.touch_updated_at();
select core.enable_audit('miete.dauerkosten', 'DAUERKOSTEN', 'id', '', 'updated_at');

-- Beträge ab Stichtag (neuer Bescheid, Beitragsanpassung = neue Zeile); der erste gilt ab Beginn
create table miete.dauerkosten_betraege (
  id             serial primary key,
  dauerkosten_id integer not null references miete.dauerkosten(id) on delete cascade,
  gueltig_ab     date not null,
  betrag         numeric(10,2) not null check (betrag >= 0),
  unique (dauerkosten_id, gueltig_ab)
);
select core.enable_audit('miete.dauerkosten_betraege', 'DAUERKOSTEN', 'dauerkosten_id');

-- Anlagen wie bei den Versorgungsverträgen: Datei in Paperless, hier nur die Verknüpfung; oder ein Link
create table miete.dauerkosten_anlagen (
  id             serial primary key,
  dauerkosten_id integer not null references miete.dauerkosten(id) on delete cascade,
  dateiname      text not null,
  url            text,
  groesse        integer,
  paperless_id   integer,
  ablage_fehler  text,
  erstellt_von   text,
  erstellt_am    timestamptz not null default now()
);
create index on miete.dauerkosten_anlagen (paperless_id);
select core.enable_audit('miete.dauerkosten_anlagen', 'DAUERKOSTEN', 'dauerkosten_id', '', 'erstellt_am');

alter table miete.kosten add column dauerkosten_id integer references miete.dauerkosten(id) on delete set null;
-- Der Beleg ersetzt Tage – ohne Leistungszeitraum wüsste niemand, welche
alter table miete.kosten add constraint kosten_dauerkosten_zeitraum check (dauerkosten_id is null or von is not null);
create index on miete.kosten (dauerkosten_id);
-- bewusst zusätzliche Kosten derselben Kostenart (Sperrmüll neben der Müllabfuhr): nicht mehr als „doppelt?“ melden
alter table miete.kosten add column dauerkosten_zusatz boolean not null default false;
