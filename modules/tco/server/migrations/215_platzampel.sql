-- Platzampel je Platz, Zustandsmeldung, Sperre bis „geplant bis“ und Wiedereinplanen abgesagter Termine (Issue #805, 17.12.2026)
--
-- Ampel: wird aus den offenen Meldungen der Instandhaltung je Platz abgeleitet (Rot: unbespielbar/Sicherheitsrisiko oder
-- gesperrt, Gelb: eingeschränkt). Zustandsmeldung: eigene Art für Nässe, Frost u. a. – ohne Foto und Zuständigkeit, mit
-- Pflichtdatum „geplant bis“, nach dem sie sich selbst schließt. Sperre: Platzwart (Recht „Schadensmeldungen bearbeiten“)
-- sperrt sofort bis „geplant bis“ und sagt alle Termine ab; ohne dieses Recht entsteht ein Sperrvorschlag an den Vorstand.
-- Abgesagte Termine werden mit der Meldung verknüpft festgehalten; endet die Sperre früher, können sie wieder angeboten
-- werden (reserviert, bis der Buchende annimmt oder ablehnt bzw. die Frist abläuft).

alter table tco.ih_meldung add column if not exists art text not null default 'SCHADEN' check (art in ('SCHADEN', 'ZUSTAND'));

-- Kategorie für Zustandsmeldungen (an allen Plätzen meldbar)
insert into tco.ih_kategorie (bezeichnung, sort)
select 'Platzzustand', 950 where not exists (select 1 from tco.ih_kategorie where lower(bezeichnung) = 'platzzustand');
insert into tco.ih_anlage_kategorie (anlage_id, kategorie_id)
select a.id, k.id from tco.ih_anlage a cross join tco.ih_kategorie k
 where a.platz_id is not null and lower(k.bezeichnung) = 'platzzustand'
on conflict do nothing;

-- Sperrvorschlag an den Vorstand (wer nicht selbst sperren darf)
create table if not exists tco.platz_sperrvorschlag (
  id              serial primary key,
  meldung_id      int  not null references tco.ih_meldung (id) on delete cascade,
  status          text not null default 'OFFEN' check (status in ('OFFEN', 'ANGENOMMEN', 'ABGELEHNT')),
  grund           text,
  von             text not null,
  am              timestamptz not null default now(),
  entschieden_von text,
  entschieden_am  timestamptz,
  begruendung     text
);
create index if not exists platz_sperrvorschlag_offen_idx on tco.platz_sperrvorschlag (meldung_id) where status = 'OFFEN';
select core.enable_audit('tco.platz_sperrvorschlag', 'SCHADEN', 'meldung_id');

-- durch eine Sperre abgesagte Termine (Buchungen und Termine fester Belegungen)
create table if not exists tco.platz_absage (
  id              serial primary key,
  meldung_id      int  references tco.ih_meldung (id) on delete set null,
  platz_id        int  not null,
  datum           date not null,
  zeit_von        text not null,                    -- HH:MI
  zeit_bis        text not null,                    -- HH:MI (24:00 = Mitternacht)
  art             text not null check (art in ('EINZEL', 'ABO', 'FEST')),
  bid             text,                             -- Buchung (EINZEL/ABO)
  status_alt      text,                             -- Status der Buchung vor der Absage
  beleg_id        int,                              -- feste Belegung (FEST)
  bezeichnung     text not null,                    -- Buchender bzw. Bezeichnung der festen Belegung
  benutzer_id     uuid references core.users (id) on delete set null,
  status          text not null default 'ABGESAGT'
                  check (status in ('ABGESAGT', 'ANGEBOTEN', 'ANGENOMMEN', 'ABGELEHNT', 'VERFALLEN')),
  angebot_bis     timestamptz,
  angeboten_von   text,
  entschieden_am  timestamptz,
  entschieden_von text,
  am              timestamptz not null default now(),
  von             text not null
);
create index if not exists platz_absage_meldung_idx on tco.platz_absage (meldung_id);
create index if not exists platz_absage_angebot_idx on tco.platz_absage (platz_id, datum) where status = 'ANGEBOTEN';
select core.enable_audit('tco.platz_absage', 'PLATZ_ABSAGE', 'id', '', 'am');

-- Fristen für das Wiederanbieten: Angebot gilt n Stunden, höchstens bis m Stunden vor Beginn
alter table tco.ih_einstellungen add column if not exists angebot_stunden int not null default 24 check (angebot_stunden between 1 and 168);
alter table tco.ih_einstellungen add column if not exists angebot_vorlauf int not null default 4 check (angebot_vorlauf between 0 and 72);
