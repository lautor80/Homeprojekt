-- Belegeingang (25.12.2026, „Alles an einem Ort“, Stufe 3): Rechnungen und Bescheide in der Übersicht ablegen, das Portal liest sie
-- lokal aus, der Vermieter bestätigt. Die Datei liegt nur bis zur Ablage in Paperless hier, danach ist `inhalt` leer. Die Prüfsumme
-- bleibt und erkennt eine zweite Ablage derselben Datei.
create table miete.eingang (
  id            serial primary key,
  objekt_id     integer not null references miete.objekt(id),
  dateiname     text not null,
  mime          text not null,
  groesse       integer not null,
  pruefsumme    text not null unique,
  inhalt        bytea,
  text          text not null default '',     -- gelesener Text, für die Neuerkennung nach einem Hauswechsel
  erechnung     jsonb,                        -- Angaben einer E-Rechnung (Vorrang vor der Texterkennung)
  haus_gewaehlt boolean not null default false,
  kosten_id     integer unique references miete.kosten(id) on delete cascade,
  ablage_fehler text,
  ablage_seit   timestamptz,                  -- laufende Ablage in Paperless (sperrt eine zweite für 20 Minuten)
  erstellt_von  text,
  erstellt_am   timestamptz not null default now()
);
create index on miete.eingang (objekt_id);
select core.enable_audit('miete.eingang', 'BELEGEINGANG', 'id', '', 'inhalt,text,erechnung,erstellt_am,ablage_seit');
