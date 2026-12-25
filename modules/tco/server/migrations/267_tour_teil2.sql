-- Club-Tour Teil 2 (25.12.2026): Taktikwechsel im laufenden Spiel, Motor-Version, echtes Tennis als Punktequelle,
-- Trainer und Outfits durch Erfolge.

-- Trainer: einer von drei (Technik, Körper, Kopf) – Steigern in dieser Gruppe kostet einen Punkt weniger.
-- trainer_seit: Tag der Wahl (Europe/Berlin); ein Wechsel geht frühestens 28 Tage danach.
alter table tco.tour_spieler add column if not exists trainer text check (trainer in ('technik', 'koerper', 'kopf'));
alter table tco.tour_spieler add column if not exists trainer_seit date;
-- Echtes Tennis: bis zu diesem Tag (Europe/Berlin) geprüft – der Lauf sieht je Spieler höchstens einmal am Tag nach
alter table tco.tour_spieler add column if not exists echt_stand date;
-- zuletzt gesehene Leistungsklasse (tco.mitglieder_lk): Vergleichswert für „LK verbessert“; nie die Grundstärke des Spielers
alter table tco.tour_spieler add column if not exists echt_lk numeric(4,1);
-- Spielstände, keine Vereinsdaten: wie bisher nur Anlage, Name und Löschung im Änderungsbeleg
select core.enable_audit('tco.tour_spieler', 'TOUR_SPIELER', 'id', '',
  'daten,kraft,form,punkte_frei,kraft_stand,angelegt_am,geaendert_am,trainer,trainer_seit,echt_stand,echt_lk');

-- Gutschriften aus echtem Tennis: je Spieler, Art und Quelle genau einmal (so darf der Lauf beliebig oft laufen)
create table if not exists tco.tour_echt (
  id         bigserial primary key,
  spieler_id bigint not null references tco.tour_spieler (id) on delete cascade,
  -- buchung: gespielte Platzbuchung; trainer: Trainerstunde als Teilnehmer; sieg: Sieg im Spielbericht; lk: LK verbessert
  art        text not null check (art in ('buchung', 'trainer', 'sieg', 'lk')),
  -- Schlüssel des Ereignisses in seiner Quelle (z. B. Buchung und Tag, Spieltag und Nummer des Spiels, Jahr und LK)
  quelle     text not null,
  -- Tag des Ereignisses (nicht der Gutschrift)
  tag        date not null,
  text       text not null,
  -- gutgeschriebene Trainingspunkte bzw. Form
  punkte     integer not null default 0 check (punkte >= 0),
  form       real not null default 0,
  am         timestamptz not null default now(),
  unique (spieler_id, art, quelle)
);
create index if not exists tour_echt_tag on tco.tour_echt (spieler_id, tag);

-- Spiel: stand zählt jedes Neurechnen (Taktikwechsel) – wer zuschaut, fragt danach und lädt bei einer Änderung neu.
alter table tco.tour_spiele add column if not exists stand integer not null default 0;
-- Was das Rechnen bei den Tour-Spielern gebucht hat, je Seite { kraft, form } (abgezogene Kraft, Änderung der Form) –
-- damit ein Neurechnen die Wirkung ersetzt statt sie doppelt zu buchen. Die Zahl der Wechsel je Seite steht in duell.wechsel.
alter table tco.tour_spiele add column if not exists gebucht jsonb;
