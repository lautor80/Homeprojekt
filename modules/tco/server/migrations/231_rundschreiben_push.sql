-- Rundschreiben auch als Push-Nachricht (19.12.2026): Ist „push“ gesetzt, bekommen die Empfänger nach dem Versand
-- zusätzlich einen kurzen Hinweis aufs Handy (Art „tco:RUNDSCHREIBEN“, je Benutzer abschaltbar). Die E-Mail bleibt der
-- verlässliche Kanal; Push erreicht nur Benutzer mit Portal-Zugang und eingeschaltetem Gerät.
alter table tco.rundschreiben add column if not exists push boolean not null default true;
