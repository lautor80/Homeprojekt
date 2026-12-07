# Zeitachse im Dunkelmodus (#11)

*Platz buchen*, Tagesansicht: Die farbigen Preiszonen der Zeitachse haben im Dunkelmodus gedeckte, dunkle Flächen mit hellen Rändern in denselben Farbtönen, die Uhrzeit bleibt hell (Kontrast mindestens 4,5:1, geprüft in `server/test/tco_platz_dunkel.test.ts`); Regeln mit `[data-portal-theme='dunkel']` in `modules/tco/web/platz/platz.css`. Der helle Modus ist unverändert
