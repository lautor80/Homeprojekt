-- Vereinskalender: Fahrgemeinschaften zu Auswärtsspielen (Issue #807, 17.12.2026). Bei Auswärtsspielen (Titel „… (auswärts) …“
-- aus nuLiga) automatisch, bei anderen Veranstaltungen per Schalter. Fahrer bieten Plätze an, Mitfahrer tragen sich ein; der
-- Mannschaftsführer sieht, wer noch keine Mitfahrt hat. Hinweise vor dem Termin über den Job „tco.kalender.fahrgemeinschaft“.
alter table tco.kal_events add column if not exists fahrgemeinschaft boolean;   -- null = automatisch (Auswärtsspiel)

create table if not exists tco.kal_fahrt (
  id           serial primary key,
  event_id     int  not null references tco.kal_events (id) on delete cascade,
  fahrer_adrnr text not null,
  plaetze      int  not null check (plaetze between 1 and 8),
  abfahrt      text,                               -- HH:MI am Veranstaltungstag
  treffpunkt   text not null default 'Clubhaus',
  notiz        text,
  angelegt_am  timestamptz not null default now(),
  angelegt_von text,
  unique (event_id, fahrer_adrnr)
);
select core.enable_audit('tco.kal_fahrt', 'KAL_FAHRT', 'event_id,id');

create table if not exists tco.kal_mitfahrt (
  fahrt_id     int  not null references tco.kal_fahrt (id) on delete cascade,
  event_id     int  not null references tco.kal_events (id) on delete cascade,
  adrnr        text not null,
  am           timestamptz not null default now(),
  von          text,
  primary key (fahrt_id, adrnr),
  unique (event_id, adrnr)                         -- je Veranstaltung höchstens eine Mitfahrt
);
select core.enable_audit('tco.kal_mitfahrt', 'KAL_FAHRT', 'event_id,adrnr', '', 'am');

-- Hinweise: einmal je Veranstaltung, Art und Person
create table if not exists tco.kal_fahrt_hinweis (
  event_id int  not null references tco.kal_events (id) on delete cascade,
  art      text not null check (art in ('OHNE', 'ABFAHRT')),
  adrnr    text not null,
  am       timestamptz not null default now(),
  primary key (event_id, art, adrnr)
);

create table if not exists tco.kal_fahrt_cfg (
  id                 int primary key default 1 check (id = 1),
  hinweis_stunden    int not null default 48 check (hinweis_stunden between 1 and 336),   -- „noch keine Mitfahrt“ so lange vor Beginn
  erinnerung_minuten int not null default 120 check (erinnerung_minuten between 15 and 1440) -- Push mit Treffpunkt so lange vor der Abfahrt
);
insert into tco.kal_fahrt_cfg (id) values (1) on conflict do nothing;
select core.enable_audit('tco.kal_fahrt_cfg', 'KAL_FAHRT', 'id');
