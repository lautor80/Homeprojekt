# Jobs (Administration)

Administration → System → **Jobs** (`/admin/jobs`) zeigt alle Hintergrundläufe des Portals – des Kerns und der aktiven
Module – als **Jobs**. Ein Job ist eine Funktion, die als einzelner **Lauf** ausgeführt wird: **nach Plan** oder **von Hand**.

**Gliederung:** je **Kategorie** eine Tabelle (Teil des Job-Bereichs vor „→“), darin die Spalte *Bereich* mit dem
Unterbereich (`web/src/pages/jobsKategorien.ts`, Test `server/test/jobs_kategorien.test.ts`): **Finanzen** (Mahnwesen,
Rechnungen verwalten), **Mitglieder** (Ausgetretene Mitglieder, Geburtstage, Rundschreiben, Zugänge), **System** (Jobs, Sicherung,
Claude-Verbrauch); übrige Jobs unter ihrem Menübereich (Allgemein, Dokumente, Instandhaltung, Jugend, Tennishalle).

**Bedienung:**
- **Ein-/ausplanen und Plan:** je Job *eingeplant* ja/nein und der Plan – entweder ein **Intervall** (1 Minute bis 1 Woche,
  „alle 60 Minuten“) oder **täglich** zu einer Uhrzeit, wahlweise nur an bestimmten Wochentagen („täglich 02:30 (Mo–Fr)“).
  Zeiten gelten in Europe/Berlin; eine Uhrzeit, die es bei der Umstellung auf Sommerzeit nicht gibt, läuft eine Stunde später,
  eine doppelte Uhrzeit im Herbst nur einmal. *Standard* setzt Plan und Einplanung auf die Vorgabe des Jobs zurück.
  Planänderungen haben Änderungsbelege (Objekt „Job (Plan)“, Aktionen `JOB_EINPLANEN`, `JOB_AUSPLANEN`, `JOB_STANDARD`).
- **Jetzt ausführen:** startet sofort einen Lauf (auch für ausgeplante Jobs).

Was der Job dabei anders macht, steht in seiner
  Beschreibung – z. B. exportiert der Nextcloud-Export von Hand sofort, unabhängig von Uhrzeit und Schalter (die Einrichtung
  muss vollständig sein). Je Job läuft höchstens ein Lauf gleichzeitig (sonst 409).
- **Protokoll je Lauf:** Liste der Läufe (Filter Job, Status, Zeitraum) mit Auslöser (*Plan*/*Manuell*), Start, Dauer,
  Status, Ergebnis und Zahl der Warnungen/Fehler; je Lauf die Protokollzeilen mit Zeit, Stufe (info, warnung, fehler) und Text.
- **Abbrechen:** fordert den Abbruch eines laufenden Laufs an; der Job bemerkt ihn an seinem `AbortSignal` (bei mehreren
  Server-Instanzen spätestens nach 30 Sekunden). Ein begonnener Nextcloud-Export läuft zu Ende, damit kein halber Stand bleibt.

**Rechte** (Rollenpflege → Administration → System → Jobs): `core.jobs:display` Jobs, Pläne und Protokolle ansehen;
`core.jobs:edit` ein- und ausplanen, Plan ändern; `core.jobs:execute` „Jetzt ausführen“ und Abbrechen. Manche Jobs verlangen
für „Jetzt ausführen“ zusätzlich das Recht ihrer App (`JobDef.recht`, z. B. `core.backup:create` für den Nextcloud-Export).

**Status:** `LAEUFT`; `OK`; `WARNUNG` (Protokollzeilen der Stufe warnung oder fehler); `FEHLER` (Ausnahme – die Meldung
steht im Protokoll und als Ergebnis); `ABGEBROCHEN` (Abbruch angefordert, oder der Server wurde während des Laufs beendet bzw.
neu gestartet: kein Lebenszeichen seit 5 Minuten). Hatte ein Lauf **nach Plan** nichts zu tun (`ctx.leer()`, z. B. die
minütliche Prüfung des Nextcloud-Exports vor der Uhrzeit), wird er **nicht aufbewahrt**. Ein fehlgeschlagener Lauf nach Plan
meldet eine **Störung im Arbeitsvorrat** (*Administration*, „Job fehlgeschlagen“, Quelle `JOB`, Absprung `/admin/jobs?job=<id>`),
die sich beim nächsten erfolgreichen Lauf von selbst schließt.

**Aufbewahrung:** Läufe und ihre Protokolle bleiben **90 Tage**; der Kern-Job *Laufprotokolle aufräumen* (`core.jobs.aufraeumen`,
täglich 03:20) löscht ältere. Weitere Kern-Jobs: *Nextcloud-Export der Sicherung* (`core.backup.nextcloud`, jede Minute –
prüft die Fälligkeit laut Einrichtung unter *System → Sicherung*, wie bisher mit Wiederholung nach Fehlschlag), *Sicherung (Kopia)* (`core.backup.kopia`, täglich 02:30) und *Sicherung prüfen (Kopia)*
(`core.backup.kopia_pruefung`, sonntags 04:15) – beide tun nichts, solange die Sicherung unter *System → Sicherung* nicht
eingeschaltet ist, siehe [Sicherung mit Delta-Load](sicherung-kopia.md).

**Technik:** Tabellen `core.jobs` (Plan je Job, nächster Start), `core.job_laeufe`, `core.job_protokoll` (Migration
`020_jobs.sql`); Typen `server/src/job-typen.ts`, Pläne `server/src/job-plan.ts`, Läufe und Planer `server/src/jobs.ts`,
Kern-Jobs `server/src/jobs-kern.ts`, Routen `server/src/routes/jobs.ts` (`GET /api/admin/jobs`, `PUT /api/admin/jobs/:id/plan`,
`POST /api/admin/jobs/:id/standard`, `POST /api/admin/jobs/:id/ausfuehren`, `GET /api/admin/jobs/laeufe`,
`GET /api/admin/jobs/laeufe/:id`, `POST /api/admin/jobs/laeufe/:id/abbrechen`). Der Planer prüft alle 30 Sekunden (nur im
Server-Prozess, nicht in Tests) und beansprucht fällige Jobs atomar (`update core.jobs set naechster_lauf = <neu> where
naechster_lauf = <gelesen>`) – mit mehreren Instanzen startet jeder Lauf genau einmal; ein eindeutiger Index auf laufende
Läufe verhindert zwei Läufe desselben Jobs. Protokollzeilen werden gepuffert und spätestens nach einer Sekunde geschrieben.

**Jobs eines Moduls anmelden:** `ServerModule.jobs` (Typ `JobDef[]`, am besten in `modules/<modul>/server/jobs.ts`):
```ts
{
  id: '<modul>.<name>',            // Präfix des Moduls, eindeutig – sonst startet der Server nicht
  text: 'Abo-Bewerbungen: Erinnerung, Verfall, Angebote',
  beschreibung: 'Was der Lauf tut – und was er bei „Jetzt ausführen“ anders macht.',
  bereich: 'Sport → Platz buchen',  // Gruppierung in der App
  standardPlan: { art: 'intervall', minuten: 60 },  // oder { art: 'taeglich', uhrzeit: '02:30', wochentage: [1, 2, 3, 4, 5] }
  standardEingeplant: true,        // Vorgabe true
  recht: '<modul>.<objekt>:execute', // optional: zusätzlich für „Jetzt ausführen“
  async ausfuehren(ctx) {          // ctx: laufId, manuell, von, log(text, stufe?), signal, leer()
    if (!ctx.manuell && !faellig()) return ctx.leer();
    ctx.log('…');
    return 'kurze Zusammenfassung';  // Ergebnisspalte; Ausnahme = FEHLER
  },
}
```
Kein eigenes `setInterval` mehr für Hintergrundläufe: Jeder Job ist eine Ereignisquelle `job:<id>` in
`modules/tco/server/dashboard/ereignisquellen.ts` (geprüft von `server/test/arbeitsvorrat_absicherung.test.ts`).
Funktionsschalter: Ein abgeschalteter Bereich läuft nach Plan nicht (der Job prüft das selbst); von Hand bleibt er möglich,
soweit fachlich sicher. Tests: `server/test/jobs.test.ts` (mit Datenbank, Testjobs über `testJobRegistrieren`),
`server/test/jobs_plan.test.ts` (Pläne ohne Datenbank).