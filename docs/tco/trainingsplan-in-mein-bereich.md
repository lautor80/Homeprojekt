# Trainingsplan in „Mein Bereich“

*Mein Bereich → Trainingsplan*: zeigt Mitgliedern nur den **freigegebenen** Trainingsplan (Kalender, Sondertermine, Hinweis) mit **PDF herunterladen** und „Ansehen und drucken“ – ohne Pflege, auch für den Jugendwart (`GET /trainingsplan?ansicht=1`). Ohne Jahr öffnet sich das laufende Jahr, sonst das nächste bzw. letzte freigegebene. Die Pflege heißt jetzt *Jugend → Trainingsplan erstellen* und braucht `tco.trainingsplan:edit`; `tco.trainingsplan:display` steht in der Rollenpflege unter „Mein Bereich“. Test `tco_trainingsplan_routen`
