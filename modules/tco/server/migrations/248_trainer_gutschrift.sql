-- Trainervergütung (Konzept Zahlungslauf, E-Rechnungen, Pauschalen, Abschnitt 3; Entscheidung 21.12.2026):
--  - Gutschrift optional: Ist beim Trainer „Gutschrift“ gewählt und die Vereinbarung hinterlegt, wird der Zeitnachweis als
--    „Gutschrift“ (§ 14 Abs. 2 Satz 2 UStG) erstellt – mit USt-IdNr. bzw. Steuernummer und Umsatzsteuer oder Kleinunternehmer-Hinweis.
--  - Jahreserklärung zur Übungsleiter- bzw. Ehrenamtspauschale (Freibetrag nicht anderweitig ausgeschöpft), mit Zeitstempel.
alter table tco.mitgliedera add column if not exists ust_id text;
-- Umsatzsteuersatz der Gutschrift in Prozent; null oder 0 = Kleinunternehmer (§ 19 UStG)
alter table tco.mitgliedera add column if not exists ust_satz numeric(4,2);
alter table tco.mitgliedera add column if not exists gutschrift_vereinbart_am date;

create table if not exists tco.pauschale_erklaerung (
  adrnr        text not null,
  jahr         integer not null,
  art          text not null check (art in ('UL', 'EA')),
  -- SELBST: vom Trainer im Portal bestätigt · PAPIER: vom Kassenwart erfasst (unterschriebene Erklärung liegt vor)
  weg          text not null check (weg in ('SELBST', 'PAPIER')),
  erklaert_am  timestamp not null default now(),
  erfasst_von  text not null,
  text         text not null,
  primary key (adrnr, jahr)
);
select core.enable_audit('tco.pauschale_erklaerung', 'MITGLIED', 'adrnr');
