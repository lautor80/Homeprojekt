-- Balkonkraftwerk (20.12.2026, Torsten): „Netzstrom zu Speicher“ aus dem Anker-Export – was die Anlage selbst aus dem Netz zieht
-- (Speicher laden, Akku warm halten). Teil des Eigenbedarfs der Anlage (Erzeugung − selbst genutzt − Einspeisung).
alter table miete.pv_tage add column netz_speicher numeric(9,3) not null default 0;
