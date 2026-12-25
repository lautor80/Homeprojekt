-- Jahresabrechnung in fünf Schritten (25.12.2026): neuer Abschlag mit der Abrechnung und Nachweis, was wann an wen ging.

-- entschiedener Abschlag; ohne abschlag_ab bleibt er wie bisher. Erst mit dem Versand wird daraus eine Kondition des Mietverhältnisses.
alter table miete.abrechnungen
  add column abschlag_neu    numeric(10,2) check (abschlag_neu >= 0),
  add column abschlag_ab     date check (extract(day from abschlag_ab) = 1),
  add constraint abschlag_vollstaendig check (abschlag_ab is null or abschlag_neu is not null);

-- Versand überlebt das Wiederöffnen der Abrechnung (abrechnung_id wird leer, das versendete PDF bleibt)
create table miete.abrechnung_versand (
  id            serial primary key,
  vertrag_id    integer not null references miete.vertraege(id),
  jahr          integer not null,
  abrechnung_id integer references miete.abrechnungen(id) on delete set null,
  art           text not null check (art in ('email', 'uebergabe', 'vermerk')),
  an            text,
  betreff       text,
  datum         date not null,
  status        text not null check (status in ('laeuft', 'gesendet', 'fehler', 'unklar')),
  fehler        text,
  absender      text,
  pdf           bytea,
  -- mit dieser Fassung mitgeteilter Abschlag
  abschlag_neu  numeric(10,2),
  abschlag_ab   date,
  benutzer      text,
  erstellt_am   timestamptz not null default now()
);
create index abrechnung_versand_vertrag_idx on miete.abrechnung_versand (vertrag_id, jahr);
select core.enable_audit('miete.abrechnung_versand', 'NKABRECHNUNG', 'jahr,vertrag_id', '', 'pdf,erstellt_am');

-- bisher nur als versendet vermerkte Abrechnungen: ohne aufbewahrtes PDF
insert into miete.abrechnung_versand (vertrag_id, jahr, abrechnung_id, art, datum, status)
select vertrag_id, jahr, id, 'vermerk', versendet_am, 'gesendet' from miete.abrechnungen where versendet_am is not null;
