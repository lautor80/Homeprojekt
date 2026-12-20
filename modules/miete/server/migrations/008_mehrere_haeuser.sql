-- Mehrere Häuser (20.12.2026, Torsten): Neben dem vermieteten Haus weitere Häuser, z. B. das eigene Wohnhaus, das nur der
-- Dokumentation von Verträgen und Verbräuchen dient. Nutzung „vermietet“ = wie bisher mit Mietern und Nebenkostenabrechnung,
-- „eigen“ = selbst bewohnt: Zähler, Ablesungen, Versorgungsverträge und laufende Kosten, keine Mieter, keine Abrechnung.
-- Wohnungen, Zähler, Kostenarten, laufende Kosten und Abrechnungszeiträume gehören je zu einem Haus; Mietverhältnisse,
-- Mieteingänge, Abrechnungen und Versorgungsverträge hängen über Wohnung bzw. Zähler am Haus. Bestehende Daten = Haus 1.

alter table miete.objekt drop constraint if exists objekt_id_check;
create sequence if not exists miete.objekt_id_seq owned by miete.objekt.id;
select setval('miete.objekt_id_seq', greatest((select max(id) from miete.objekt), 1));
alter table miete.objekt alter column id set default nextval('miete.objekt_id_seq');
alter table miete.objekt
  add column nutzung text not null default 'vermietet' check (nutzung in ('vermietet', 'eigen')),
  add column sort    integer not null default 0;

alter table miete.einheiten add column objekt_id integer references miete.objekt(id);
update miete.einheiten set objekt_id = 1;
alter table miete.einheiten alter column objekt_id set not null;
alter table miete.einheiten drop constraint if exists einheiten_kuerzel_key;
alter table miete.einheiten add constraint einheiten_objekt_kuerzel_key unique (objekt_id, kuerzel);

alter table miete.zaehler add column objekt_id integer references miete.objekt(id);
update miete.zaehler set objekt_id = 1;
alter table miete.zaehler alter column objekt_id set not null;
create index on miete.zaehler (objekt_id);

alter table miete.kostenarten add column objekt_id integer references miete.objekt(id);
update miete.kostenarten set objekt_id = 1;
alter table miete.kostenarten alter column objekt_id set not null;
alter table miete.kostenarten drop constraint if exists kostenarten_bezeichnung_key;
alter table miete.kostenarten add constraint kostenarten_objekt_bezeichnung_key unique (objekt_id, bezeichnung);

alter table miete.kosten add column objekt_id integer references miete.objekt(id);
update miete.kosten set objekt_id = 1;
alter table miete.kosten alter column objekt_id set not null;
create index on miete.kosten (objekt_id, datum);

alter table miete.abrechnungszeitraeume add column objekt_id integer references miete.objekt(id);
update miete.abrechnungszeitraeume set objekt_id = 1;
alter table miete.abrechnungszeitraeume alter column objekt_id set not null;
alter table miete.abrechnungszeitraeume drop constraint abrechnungszeitraeume_pkey;
alter table miete.abrechnungszeitraeume add primary key (objekt_id, jahr);
select core.enable_audit('miete.abrechnungszeitraeume', 'NKZEITRAUM', 'objekt_id,jahr');
