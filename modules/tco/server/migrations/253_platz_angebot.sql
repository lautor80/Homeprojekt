-- Freie Hallenstunden anbieten (platz/angebot.ts, 23.12.2026): Wer es ausdrücklich eingeschaltet hat, bekommt am Vorabend eine
-- Nachricht, wenn morgen zu seinen Wunschzeiten die Halle frei ist. Ohne Zeile in dieser Tabelle geht nichts hinaus.
create table if not exists tco.platz_angebot (
  benutzer_id    uuid primary key references core.users(id) on delete cascade,
  -- Wunschzeiten: Wochentag 1–7 (Mo–So) und Tageszeit V/M/N/A (Vormittag, Mittag, Nachmittag, Abend), z. B. {2V,3M}
  felder         text[] not null,
  -- höchstens so viele Nachrichten in sieben Tagen
  je_woche       int not null default 1 check (je_woche between 1 and 3),
  -- Zeitpunkt der Zustimmung (Einschalten durch die Person selbst)
  zugestimmt_am  timestamptz not null default now()
);
-- verschickte Angebote: je Person und Spieltag höchstens eines, Grundlage der Wochengrenze
create table if not exists tco.platz_angebot_versand (
  benutzer_id  uuid not null references core.users(id) on delete cascade,
  datum        date not null,
  gesendet     timestamptz not null default now(),
  primary key (benutzer_id, datum)
);
