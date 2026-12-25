-- Club-Tour: Forderungsspiele (25.12.2026, Wunsch Torsten). Ein Mitglied fordert außer der Reihe den Tour-Spieler eines
-- anderen Mitglieds. Nimmt der Geforderte an, rechnet der Server das Spiel wie ein Turnierspiel (tco.tour_spiele) – nach
-- Matchplan und Fähigkeiten, niemand muss dabei sein. Es zählt für Form, Kraft und Trainingspunkte, nicht für die Rangliste.
-- Spielstände, keine Vereinsdaten: keine Änderungsbelege (wie Meldungen, Spiele und Punkte).

create table if not exists tco.tour_forderungen (
  id             bigserial primary key,
  -- wer fordert und wer gefordert ist (Tour-Spieler, nie Computergegner)
  von_spieler    bigint not null references tco.tour_spieler (id) on delete cascade,
  an_spieler     bigint not null references tco.tour_spieler (id) on delete cascade,
  -- Matchplan je Seite: der Fordernde wählt beim Fordern, der Geforderte beim Annehmen
  plan_von       text not null check (plan_von in ('sicher', 'druckRH', 'netz', 'tempo', 'variation')),
  plan_an        text check (plan_an in ('sicher', 'druckRH', 'netz', 'tempo', 'variation')),
  -- offen: wartet auf Antwort; angenommen: Spiel angesetzt oder gerechnet; gespielt: Ergebnis sichtbar, Trainingspunkte
  -- gutgeschrieben; abgelehnt / zurueckgezogen / verfallen (keine Antwort bis verfaellt_am) / abgesagt (Vorstand)
  status         text not null default 'offen' check (status in ('offen', 'angenommen', 'gespielt', 'abgelehnt', 'zurueckgezogen', 'verfallen', 'abgesagt')),
  angelegt_am    timestamptz not null default now(),
  verfaellt_am   timestamptz not null,
  beantwortet_am timestamptz,
  -- Montag der Woche (Europe/Berlin), in der angenommen wurde: daran hängen die Grenzen je Woche
  woche          date check (woche is null or extract(isodow from woche) = 1),
  -- gutgeschriebene Trainingspunkte [Fordernder, Geforderter] – gesetzt, sobald das Ergebnis sichtbar ist (genau einmal)
  punkte         jsonb,
  check (von_spieler <> an_spieler),
  check ((status in ('angenommen', 'gespielt')) = (woche is not null))
);
create index if not exists tour_forderungen_von on tco.tour_forderungen (von_spieler);
create index if not exists tour_forderungen_an on tco.tour_forderungen (an_spieler);
-- zwischen zwei Spielern höchstens eine offene Forderung und höchstens ein gewertetes Spiel je Woche
create unique index if not exists tour_forderungen_offen on tco.tour_forderungen (least(von_spieler, an_spieler), greatest(von_spieler, an_spieler)) where status = 'offen';
create unique index if not exists tour_forderungen_woche on tco.tour_forderungen (least(von_spieler, an_spieler), greatest(von_spieler, an_spieler), woche) where woche is not null;

-- Das Spiel einer Forderung steht bei den Turnierspielen: gleiche Rechnung, gleiches Nachspielen, gleicher Matchplan-Wechsel.
-- Es gehört zu einer Forderung statt zu einem Turnier (runde 0, pos 0, beide Seiten Tour-Spieler).
alter table tco.tour_spiele alter column turnier_id drop not null;
alter table tco.tour_spiele add column if not exists forderung_id bigint references tco.tour_forderungen (id) on delete cascade;
create unique index if not exists tour_spiele_forderung on tco.tour_spiele (forderung_id) where forderung_id is not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'tour_spiele_turnier_oder_forderung') then
    alter table tco.tour_spiele add constraint tour_spiele_turnier_oder_forderung check ((turnier_id is null) <> (forderung_id is null));
  end if;
end $$;
