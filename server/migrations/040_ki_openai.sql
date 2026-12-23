-- Claude-Verbrauch: Kosten von OpenAI dazu. OpenAI ruft nicht das Portal auf, sondern n8n (Workflow „TCO Paperless
-- Qualifizierung“: Belege auslesen) – das Portal holt nur die Kosten aus der Costs-API von OpenAI (/v1/organization/costs).
-- Zugang je Anwendung wie bei Anthropic: eigener Admin-Schlüssel, eigene Auswahl. Siehe server/src/lib/kiverbrauch.ts.
alter table core.ki_zugang add column if not exists openai_admin_secret text;
alter table core.ki_zugang add column if not exists openai_auswahl text[] not null default '{}';
alter table core.ki_zugang add column if not exists openai_abgerufen_am timestamptz;
alter table core.ki_zugang add column if not exists openai_fehler text;
comment on column core.ki_zugang.openai_auswahl is 'nur diese API-Schlüssel oder Projekte von OpenAI zählen (Name oder Id); leer = alle';
select core.enable_audit('core.ki_zugang', 'KI_ZUGANG', 'modul', 'admin_secret,openai_admin_secret',
                         'geaendert_am,abgerufen_am,abruf_fehler,openai_abgerufen_am,openai_fehler');

-- kosten_usd: von OpenAI berechnete Kosten; bei Anthropic leer (dort rechnet das Portal mit Listenpreisen)
alter table core.ki_verbrauch add column if not exists anbieter text not null default 'anthropic';
alter table core.ki_verbrauch add column if not exists kosten_usd numeric(18,10);
alter table core.ki_verbrauch drop constraint if exists ki_verbrauch_pkey;
alter table core.ki_verbrauch add primary key (modul, anbieter, tag, api_key_id, modell);
comment on column core.ki_verbrauch.anbieter is 'anthropic (Claude) oder openai';
comment on column core.ki_verbrauch.kosten_usd is 'vom Anbieter berechnete Kosten in USD (OpenAI); leer = Listenpreis des Modells';
