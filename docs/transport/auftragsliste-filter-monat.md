# Auftragsliste: Filter „Monat“

Neben *Geschäftsjahr* filtert *Monat* nach dem Anlagedatum (wie das Jahr); jeder Monat nennt die Zahl der Aufträge im gewählten Jahr, mit „Alle Jahre“ gilt der Monat in jedem Jahr. Der Filter wirkt im Browser auf die geladene Liste (kein neuer Abruf), bleibt beim Wechsel in den Auftrag erhalten und wird in der Variante gespeichert; ältere Varianten ohne Monat stellen „Alle Monate“ ein. Logik `modules/transport/web/monat.ts`, Test `server/test/transport_monatsfilter.test.ts`
