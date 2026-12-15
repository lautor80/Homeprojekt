-- Vorstandssitzungen: Abstimmung über einen Beschluss per QR-Code direkt aus dem Dialog „Neuer Beschluss“.
-- Beim Öffnen des Dialogs entsteht eine Abstimmung mit eigenem Code (QR-Code). Anwesende scannen, sehen den Wortlaut und stimmen
-- mit Ja, Nein oder Enthaltung ab, dazu ein kurzer Kommentar. Bis zum Sichern des Beschlusses lässt sich die eigene Stimme ändern;
-- der Dialog zeigt die Zahlen laufend. Beim Sichern werden die Stimmen in die bestehenden digitalen Stimmen (tco.vs_stimmen)
-- übernommen und die Abstimmung geschlossen. Fachlich: modules/tco/server/vorstand/beschluss-qr.ts, Doku docs/tco/vorstand-beschluss-qr.md.

create table if not exists tco.vs_abstimmungen (
  id             serial primary key,
  -- das Geheimnis im QR-Code (URL-sicher)
  code           text not null unique check (length(code) >= 12),
  top_id         int  not null references tco.vs_tops (id) on delete cascade,
  -- gesetzt beim Sichern (neuer Beschluss) oder von Anfang an (bestehender Beschluss)
  eintrag_id     int references tco.vs_eintraege (id) on delete cascade,
  -- Wortlaut, den die Abstimmenden sehen (Entwurf aus dem Dialog; gesperrt ab der ersten Stimme)
  text           text not null default '',
  status         text not null default 'OFFEN' check (status in ('OFFEN', 'GESCHLOSSEN')),
  -- zählt bei jeder Änderung hoch – der Dialog fragt „seit Version n“ und bekommt nur Neues
  version        int  not null default 1,
  erstellt_am    timestamptz not null default now(),
  erstellt_von   text,
  geschlossen_am timestamptz,
  geschlossen_von text
);
create index if not exists vs_abstimmungen_top_idx on tco.vs_abstimmungen (top_id, status);
select core.enable_audit('tco.vs_abstimmungen', 'VS_SITZUNG', 'id', '', 'version');

-- Stimmen der laufenden Abstimmung: je Person eine, änderbar bis zum Schließen
create table if not exists tco.vs_abstimmung_stimmen (
  abstimmung_id     int  not null references tco.vs_abstimmungen (id) on delete cascade,
  adrnr             text not null,
  name              text not null check (btrim(name) <> ''),
  stimme            text not null check (stimme in ('JA', 'NEIN', 'ENTHALTUNG')),
  kommentar         text check (kommentar is null or length(kommentar) <= 500),
  weg               text not null default 'QR' check (weg in ('QR', 'HAND')),
  erstellt_am       timestamptz not null default now(),
  geaendert_am      timestamptz not null default now(),
  erfasst_von       text,
  erstellt_von_user uuid,
  primary key (abstimmung_id, adrnr)
);
create index if not exists vs_abstimmung_stimmen_adrnr_idx on tco.vs_abstimmung_stimmen (adrnr);
select core.enable_audit('tco.vs_abstimmung_stimmen', 'VS_SITZUNG', 'abstimmung_id,adrnr', '', 'geaendert_am');

-- digitale Stimmen: Kommentar und Weg „von Hand“ (Sitzungsleitung trägt für Anwesende ohne Handy ein)
alter table tco.vs_stimmen add column if not exists kommentar text;
alter table tco.vs_stimmen drop constraint if exists vs_stimmen_kommentar_check;
alter table tco.vs_stimmen add constraint vs_stimmen_kommentar_check check (kommentar is null or length(kommentar) <= 500);
alter table tco.vs_stimmen drop constraint if exists vs_stimmen_weg_check;
alter table tco.vs_stimmen add constraint vs_stimmen_weg_check check (weg in ('PORTAL', 'QR', 'HAND'));
