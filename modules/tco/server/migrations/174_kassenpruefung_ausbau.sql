-- Kassenprüfung, Ausbau (Wunsch Torsten 2026-12-09):
--  1. Kassenprüfer aus dem Mitgliederstamm: Mitgliedsnummern der Prüfer; der Text `pruefer` bleibt (Namen für Anzeige und Bericht).
--  2. Bestände: Anfangsbestand zum 01.01. mit festhalten – Probe Anfangsbestand + Bewegungen = Endbestand und Abgleich mit dem Vorjahr.
--  3. Konto-Eigenschaft „Zufallsstichprobe“ im Kontenstamm: Belege, die ein Konto ohne Zufallsstichprobe berühren (z. B. Sammeleinzug
--     der Mitgliedsbeiträge 8002 und des Jugendtrainings 8006), zieht die Kassenprüfung nicht mehr zufällig – größte Beträge und
--     Belege von Hand bleiben möglich.

alter table tco.kp_pruefungen add column if not exists pruefer_adrnr text[] not null default '{}';
alter table tco.kp_bestaende add column if not exists saldo_anfang numeric(15,2);

alter table tco.fikonten add column if not exists zufallsstichprobe boolean not null default true;
update tco.fikonten set zufallsstichprobe = false where konto in ('8002', '8006');

-- Geldkonten, die im Prüfungsjahr im Kontenstamm nicht verwendet werden, gehören nicht in offene Prüfungen (sofern noch nicht abgeglichen)
delete from tco.kp_bestaende b using tco.kp_pruefungen p, tco.fikontojahr j
 where p.id = b.pruefung_id and p.status = 'OFFEN' and b.saldo_beleg is null
   and j.konto = b.konto and j.jahr = p.jahr and not j.aktiv;
