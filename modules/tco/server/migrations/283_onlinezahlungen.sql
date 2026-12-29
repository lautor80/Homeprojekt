-- App „Onlinezahlungen“ (29.12.2026, Wunsch Torsten): „Zahlungen“ und „Zahlungsauswertung“ sind eine App. Pfad (/tco/zahlungen) und
-- Rechte (tco.onlinezahlung:display, :auswertung) bleiben.

-- Klärfälle von Hand erledigen: eine Kartenzahlung einem Thekenbeleg zuordnen (beleg gesetzt) oder ohne Gegenstück abhaken
-- (grund gesetzt). zeile = Kennung der Zahlung in der App (su-<SumUp-Id>, vz-<Belegnummer>, oz-<Referenz>).
create table if not exists tco.su_klaerung (
  zeile       text primary key,
  beleg       text unique references tco.vz_belege (rgnr) on delete cascade,
  grund       text,
  erledigt_am timestamptz not null default now(),
  erledigt_von text,
  check (beleg is not null or btrim(coalesce(grund, '')) <> '')
);
select core.enable_audit('tco.su_klaerung', 'ZAHLUNG_KLAERUNG', 'zeile', '', 'erledigt_am,erledigt_von');

-- Funktionsschalter: Die Id einer App enthält ihren Namen. Ein gesetzter Schalter von „Zahlungen“ zieht mit um.
update core.funktionen set id = 'a:tco:Onlinezahlungen'
 where id = 'a:tco:Zahlungen' and not exists (select 1 from core.funktionen where id = 'a:tco:Onlinezahlungen');
delete from core.funktionen where id in ('a:tco:Zahlungen', 'a:tco:Zahlungsauswertung');
