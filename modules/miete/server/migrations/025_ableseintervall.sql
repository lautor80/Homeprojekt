-- Ableseintervall je Zähler (02.01.2027, Torsten: gleiche Funktionen wie bei den Zählern des Vereins):
-- letzte Ablesung + Intervall = nächste Ablesung fällig. Leer = keine Fälligkeit (wie bisher).
alter table miete.zaehler add column intervall_tage int check (intervall_tage between 1 and 3660);
