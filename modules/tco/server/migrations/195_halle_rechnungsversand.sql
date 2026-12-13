-- Issue 680: Sammelversand der Hallenrechnungen als Job (docs/tco/hallenabrechnung.md, Abschnitt „Sammelversand als Job“).
-- Parameter stehen bei den Vereinseinstellungen (Einstellungen → TC Oberthal → Tennishalle → Rechnungsversand), nicht am Job:
-- Mindestbetrag je Empfänger, Probelauf („nur prüfen“ – Vorgabe an, damit der erste Lauf nichts verschickt) und der Absender
-- (Adresse eines in der Anbindung „E-Mail-Versand“ gepflegten Absenders; leer = der Job versendet nichts).
alter table tco.verein
  add column if not exists halle_versand_mindestbetrag numeric(10, 2) not null default 20 check (halle_versand_mindestbetrag >= 0),
  add column if not exists halle_versand_pruefen boolean not null default true,
  add column if not exists halle_versand_absender text not null default '';
