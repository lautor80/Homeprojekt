-- Trefferqualität der Kontierungsvorschläge im Bankimport (Issue #815, 17.12.2026): Je gebuchtem Umsatz aus der Bankdatei
-- wird festgehalten, woher der Vorschlag kam und ob er übernommen oder geändert wurde. Daraus entsteht die Auswertung
-- „Trefferqualität“ in den FI-Belegen; Quellen mit hoher Korrekturquote werden im Import gekennzeichnet.
create table if not exists tco.fi_treffer (
  internenr        text primary key,
  konto            text not null,                       -- Geldkonto des Imports
  datum            date not null,                       -- Buchungsdatum
  quelle           text,                                -- Schlüssel der Vorschlagsquelle (null = kein Vorschlag)
  ergebnis         text not null check (ergebnis in ('UEBERNOMMEN', 'GEAENDERT', 'OHNE')),
  vorschlag_konten text[] not null default '{}',
  gebucht_konten   text[] not null default '{}',
  erfasst_am       timestamptz not null default now(),
  erfasst_von      text
);
create index if not exists fi_treffer_quelle_idx on tco.fi_treffer (quelle, datum);

-- Einstellungen: ab welcher Korrekturquote (in %) und Mindestanzahl eine Quelle als auffällig gilt
create table if not exists tco.fi_treffer_cfg (
  id         int primary key default 1 check (id = 1),
  schwelle   int not null default 30 check (schwelle between 1 and 100),
  mindest    int not null default 5 check (mindest between 1 and 1000),
  geaendert_am timestamptz, geaendert_von text
);
insert into tco.fi_treffer_cfg (id) values (1) on conflict do nothing;
select core.enable_audit('tco.fi_treffer_cfg', 'FI_TREFFER', 'id', '', 'geaendert_am,geaendert_von');
