-- E-Mails an den Käufer eines Gutscheins (27.12.2026, Wunsch Torsten; gutschein/mail.ts): nach der Bestellung die Zahlungsdaten mit
-- Rechnung, nach dem Zahlungseingang der gültige Gutschein mit Code und PDF. Vorgabe aus – eingeschaltet wird unter
-- Einstellungen → Finanzen → Online-Zahlung → Gutscheine, wenn die Texte (Einstellungen → E-Mail-Texte) freigegeben sind.
alter table tco.oz_cfg add column if not exists gutschein_mail boolean not null default false;
-- Mail mit den Zahlungsdaten: wann zuletzt verschickt (automatisch oder von Hand im Gutschein)
alter table tco.gs_gutscheine add column if not exists bestellmail_am timestamptz;
-- Mail „Gutschein ist gültig“: ab wann sie fällig ist (kurz nach der Zahlung, damit ein Storno sie noch aufhält) und wann sie hinausging
alter table tco.gs_gutscheine add column if not exists mail_ab timestamptz;
alter table tco.gs_gutscheine add column if not exists mail_am timestamptz;
create index if not exists gs_gutscheine_mail_ab on tco.gs_gutscheine (mail_ab) where mail_ab is not null;
