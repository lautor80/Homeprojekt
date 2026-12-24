-- Claude-Verbrauch: Guthaben auch für OpenAI (Startguthaben und automatische Aufladung wie bei Anthropic, Migration 022) und
-- Hinweis auf Kosten, die OpenAI meldet, die aber wegen der Auswahl der API-Schlüssel/Projekte nicht mitzählen.
alter table core.ki_zugang add column if not exists openai_start_datum date;
alter table core.ki_zugang add column if not exists openai_start_usd numeric(12,4);
alter table core.ki_zugang add column if not exists openai_schwelle_usd numeric(12,4);
alter table core.ki_zugang add column if not exists openai_ziel_usd numeric(12,4);
alter table core.ki_zugang add column if not exists openai_ausgelassen jsonb not null default '[]';
comment on column core.ki_zugang.openai_start_datum is 'OpenAI: Kosten ab diesem Tag (UTC) vom Startguthaben abziehen';
comment on column core.ki_zugang.openai_start_usd is 'OpenAI: Startguthaben in USD';
comment on column core.ki_zugang.openai_schwelle_usd is 'OpenAI: automatisch aufladen, wenn das Guthaben diesen Betrag erreicht';
comment on column core.ki_zugang.openai_ziel_usd is 'OpenAI: Guthaben auffüllen auf';
comment on column core.ki_zugang.openai_ausgelassen is 'letzter Abruf: Kosten außerhalb der Auswahl, [{id, name, kosten}]';
select core.enable_audit('core.ki_zugang', 'KI_ZUGANG', 'modul', 'admin_secret,openai_admin_secret',
                         'geaendert_am,abgerufen_am,abruf_fehler,openai_abgerufen_am,openai_fehler,openai_ausgelassen');
