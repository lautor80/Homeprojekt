-- Vereinskalender, Fahrgemeinschaft (19.12.2026): „Komme selbst“ – wer zugesagt hat und direkt anreist, ist weder Fahrer
-- noch Mitfahrer. Ohne diesen Merker stünde er bei „noch ohne Fahrt“ und bekäme den Hinweis „noch keine Mitfahrt“.
create table if not exists tco.kal_fahrt_selbst (
  event_id int  not null references tco.kal_events (id) on delete cascade,
  adrnr    text not null,
  am       timestamptz not null default now(),
  von      text,
  primary key (event_id, adrnr)
);
select core.enable_audit('tco.kal_fahrt_selbst', 'KAL_FAHRT', 'event_id,adrnr', '', 'am');
