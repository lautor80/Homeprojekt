-- Club-Tour (25.12.2026): Saison mit einem K.-o.-Turnier je Woche. Jedes Mitglied hat genau einen Tour-Spieler, meldet sich
-- je Woche an und legt den Matchplan fest; der Server rechnet die Spiele, der Browser spielt sie aus den eingefrorenen
-- Eingaben (Saat, Profile, Belag, Format) nach. Freie Plätze im Tableau füllen Computergegner – auch sie stehen in der Rangliste.
-- Spielstände, keine Vereinsdaten: Änderungsbelege nur für den Tour-Spieler selbst (Anlage, Name, Löschung), nicht für
-- Kraft, Form, Trainingspunkte, Meldungen, Spiele und Punkte.

create table if not exists tco.tour_spieler (
  id           bigserial primary key,
  -- genau ein Tour-Spieler je Mitglied (wie tco.mitglied_benutzer am Adressstamm)
  adrnr        text not null unique references tco.mitgliedera (adrnr) on delete cascade,
  name         text not null check (char_length(name) between 3 and 24),
  -- TourSpieler (modules/tco/web/tennis/tour/regeln.ts): Hand, Stil, Züge, Aussehen, Werte, Skills
  daten        jsonb not null,
  kraft        real not null default 100 check (kraft between 0 and 100),
  form         real not null default 0 check (form between -10 and 10),
  -- freie Trainingspunkte (Startguthaben abzüglich der verteilten Punkte, dazu Punkte aus Übungen)
  punkte_frei  integer not null default 0 check (punkte_frei >= 0),
  -- bis zu diesem Tag (Europe/Berlin) ist die tägliche Erholung der Kraft eingerechnet
  kraft_stand  date not null default current_date,
  angelegt_am  timestamptz not null default now(),
  geaendert_am timestamptz not null default now()
);
-- Name eindeutig ohne Rücksicht auf Groß- und Kleinschreibung
create unique index if not exists tour_spieler_name on tco.tour_spieler (lower(name));
select core.enable_audit('tco.tour_spieler', 'TOUR_SPIELER', 'id', '', 'daten,kraft,form,punkte_frei,kraft_stand,angelegt_am,geaendert_am');

create table if not exists tco.tour_turniere (
  id          bigserial primary key,
  -- Montag der Turnierwoche
  woche       date not null unique check (extract(isodow from woche) = 1),
  kategorie   integer not null check (kategorie in (250, 500, 1000, 2000)),
  name        text not null,
  -- anmeldung: bis Montag 20:00 (Europe/Berlin); laeuft: ausgelost; fertig: Finale gerechnet
  status      text not null default 'anmeldung' check (status in ('anmeldung', 'laeuft', 'fertig')),
  feld        integer check (feld in (8, 16, 32)),
  runden      integer,
  -- ab hier ist das Ergebnis des Finales sichtbar (Termin + Dauer des Nachspielens)
  ende        timestamptz,
  angelegt_am timestamptz not null default now()
);

create table if not exists tco.tour_meldungen (
  turnier_id  bigint not null references tco.tour_turniere (id) on delete cascade,
  spieler_id  bigint not null references tco.tour_spieler (id) on delete cascade,
  plan        text not null check (plan in ('sicher', 'druckRH', 'netz', 'tempo', 'variation')),
  gemeldet_am timestamptz not null default now(),
  primary key (turnier_id, spieler_id)
);
create index if not exists tour_meldungen_spieler on tco.tour_meldungen (spieler_id);

create table if not exists tco.tour_spiele (
  id         bigserial primary key,
  turnier_id bigint not null references tco.tour_turniere (id) on delete cascade,
  -- 0 = erste Runde; pos = Platz im Tableau der Runde (Sieger von pos 2n und 2n+1 treffen sich in der nächsten Runde auf pos n)
  runde      integer not null,
  pos        integer not null,
  -- je Seite ein Tour-Spieler ODER ein Computergegner (Profil); der Name bleibt stehen, auch wenn der Spieler gelöscht wird
  a_spieler  bigint references tco.tour_spieler (id) on delete set null,
  a_cpu      jsonb,
  a_name     text,
  a_gesetzt  integer,
  b_spieler  bigint references tco.tour_spieler (id) on delete set null,
  b_cpu      jsonb,
  b_name     text,
  b_gesetzt  integer,
  termin     timestamptz not null,
  saat       integer not null,
  -- beim Spielbeginn eingefroren: DuellOpt (saat, profile, belag, format) – daraus rechnet der Server und spielt der Browser nach
  duell      jsonb,
  ergebnis   jsonb,
  sieger     smallint check (sieger in (0, 1)),
  -- offen: vor dem Termin; laeuft: Eingaben eingefroren, Ergebnis wird gerechnet; fertig: Ergebnis steht
  status     text not null default 'offen' check (status in ('offen', 'laeuft', 'fertig')),
  unique (turnier_id, runde, pos)
);
create index if not exists tour_spiele_faellig on tco.tour_spiele (termin) where status <> 'fertig';
create index if not exists tour_spiele_a on tco.tour_spiele (a_spieler);
create index if not exists tour_spiele_b on tco.tour_spiele (b_spieler);

create table if not exists tco.tour_punkte (
  id              bigserial primary key,
  turnier_id      bigint not null references tco.tour_turniere (id) on delete cascade,
  woche           date not null,
  spieler_id      bigint references tco.tour_spieler (id) on delete cascade,
  cpu_name        text,
  punkte          integer not null check (punkte >= 0),
  runden_gewonnen integer not null check (runden_gewonnen >= 0),
  sieg            boolean not null default false,
  -- erst ab hier zählt das Ergebnis in Rangliste und Bilanz (Termin des letzten Spiels + Dauer des Nachspielens)
  sichtbar_ab     timestamptz not null,
  check ((spieler_id is null) <> (cpu_name is null)),
  unique (turnier_id, spieler_id),
  unique (turnier_id, cpu_name)
);
create index if not exists tour_punkte_woche on tco.tour_punkte (woche);
create index if not exists tour_punkte_spieler on tco.tour_punkte (spieler_id);

create table if not exists tco.tour_training (
  id         bigserial primary key,
  spieler_id bigint not null references tco.tour_spieler (id) on delete cascade,
  tag        date not null,
  uebung     text not null,
  -- gutgeschriebene Trainingspunkte (1, mit dem Zug „Ehrgeizig“ beim sechsten Punkt der Woche 2)
  punkt      integer not null default 1 check (punkt > 0),
  am         timestamptz not null default now(),
  -- je Übung höchstens ein Punkt pro Tag
  unique (spieler_id, tag, uebung)
);

-- Rechte: bewusst in keiner Rolle. Freigabe über die Rollenpflege (wie beim Tennissimulator).
