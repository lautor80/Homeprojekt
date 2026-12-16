-- Issue 715, Stufe H4: Prüfung des Vereinshandbuchs als Aufgabe. Wird ein Kapitel zur Prüfung fällig, legt der Job
-- „tco.handbuch.pruefung“ eine Aufgabe beim verantwortlichen Ressort an (Meine Aufgaben, Benachrichtigung wie jede Aufgabe).
-- „Als geprüft vermerken“ hakt sie ab. Die Spalte verhindert eine zweite Aufgabe für dieselbe Prüfung.
alter table tco.hb_kapitel add column if not exists pruef_aufgabe_id int references tco.vs_schritte (id) on delete set null;
