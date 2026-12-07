-- Job „Geburtstagsglückwünsche per E-Mail“ (tco.jubilaeen.geburtstag): Unterschrift ({Absender}) und Bild der automatisch gesendeten
-- Glückwünsche. Ohne Unterschrift sendet der Job nichts – so geht nach dem Einspielen keine E-Mail hinaus, bis jemand sie einträgt.
alter table tco.jubilaeen_cfg add column if not exists job_absender text not null default '';
alter table tco.jubilaeen_cfg add column if not exists job_motiv text not null default 'konfetti';
