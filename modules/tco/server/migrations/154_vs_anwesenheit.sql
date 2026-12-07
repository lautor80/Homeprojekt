-- Sitzungen und Generalversammlung: Anwesenheit der Mitglieder per QR-Code.
-- Die Sitzungsleitung öffnet die Erfassung und zeigt einen QR-Code (Beamer, Ausdruck). Jedes Mitglied scannt ihn mit dem eigenen
-- Handy, meldet sich im Portal an und bestätigt seine Anwesenheit; die Pflege kann Personen auch von Hand eintragen.

-- Zustand der Erfassung je Sitzung. Der Code steht nur hier (ohne Änderungsbeleg) – er ist das Geheimnis im QR-Code.
create table tco.vs_qr (
  sitzung_id   int primary key references tco.vs_sitzungen (id) on delete cascade,
  code         text not null check (length(code) >= 12),
  offen        boolean not null default false,
  geaendert_am timestamptz not null default now(),
  geaendert_von text
);

-- Anwesenheitsliste: je Sitzung und Mitglied ein Eintrag
create table tco.vs_anwesenheit (
  sitzung_id  int  not null references tco.vs_sitzungen (id) on delete cascade,
  adrnr       text not null,
  weg         text not null default 'QR' check (weg in ('QR', 'HAND')),
  erfasst_am  timestamptz not null default now(),
  erfasst_von text,
  primary key (sitzung_id, adrnr)
);
create index vs_anwesenheit_adrnr on tco.vs_anwesenheit (adrnr);
select core.enable_audit('tco.vs_anwesenheit', 'VS_SITZUNG', 'sitzung_id,adrnr', '', 'erfasst_am');
