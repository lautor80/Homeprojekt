import { sql } from './db.js';
import { BusinessError } from './errors.js';
import { cfgLesen, cfgPruefen, exportNachPlan, exportStarten } from './backup-export.js';
import type { JobDef } from './job-typen.js';
import type { Phase } from './backup-job.js';
import { AUTO_ABSTAENDE_MIN } from './lib/mailzustellung.js';

/** Aufbewahrung der Läufe in Tagen (Job „core.jobs.aufraeumen“) */
export const LAEUFE_AUFBEWAHRUNG_TAGE = 90;

const PHASE: Partial<Record<Phase, string>> = {
  lesen: 'Daten werden gelesen', packen: 'Datei wird gepackt', hochladen: 'Upload in die Nextcloud',
  dateien: 'Dateien werden einzeln in die Nextcloud übertragen', pruefen: 'Übertragung wird geprüft', aufraeumen: 'Alte Sicherungen werden aufgeräumt',
};

/** Jobs des Kerns (Administration → System → Jobs) */
export const KERN_JOBS: JobDef[] = [
  {
    id: 'core.backup.nextcloud',
    text: 'Nextcloud-Export der Sicherung',
    beschreibung: 'Prüft jede Minute, ob der tägliche Export laut Einrichtung (Administration → System → Sicherung) fällig ist, und exportiert dann eine vollständige Sicherung in die Nextcloud. „Jetzt ausführen“ exportiert sofort, unabhängig von Uhrzeit und Schalter.',
    bereich: 'System → Sicherung',
    standardPlan: { art: 'intervall', minuten: 1 },
    recht: 'core.backup:create',
    async ausfuehren(ctx) {
      let c;
      if (ctx.manuell) {
        c = await cfgLesen();
        const fehlt = cfgPruefen(c);
        if (fehlt.length) throw new BusinessError(`Nextcloud-Export unvollständig eingerichtet: ${fehlt.join(', ')}.`);
      } else {
        c = await exportNachPlan(ctx.log);
        if (!c) return ctx.leer();
      }
      ctx.log(`Export nach ${c.ordner} startet (${c.format === 'dateien' ? 'dateiweise' : c.format === 'zip' ? 'ZIP mit XML' : 'Portal-Datei'}).`);
      const j = exportStarten(c, ctx.von.name);
      let phase: Phase = j.phase;
      let abbruchGemeldet = false;
      while (j.phase !== 'fertig' && j.phase !== 'fehler') {
        await new Promise((r) => setTimeout(r, 500));
        if (j.phase !== phase) {
          phase = j.phase;
          if (PHASE[phase]) ctx.log(`${PHASE[phase]}${j.detail ? ` – ${j.detail}` : ''}`);
        }
        if (ctx.signal.aborted && !abbruchGemeldet) {
          abbruchGemeldet = true;
          ctx.log('Abbruch angefordert – ein begonnener Export läuft zu Ende, damit kein halber Stand in der Nextcloud bleibt.', 'warnung');
        }
      }
      if (j.fehler) throw new BusinessError(j.fehler);
      return String((j.ergebnis as { text?: string } | null)?.text ?? 'Export fertig.');
    },
  },
  {
    id: 'core.jobs.aufraeumen',
    text: 'Laufprotokolle aufräumen',
    beschreibung: `Löscht Läufe und ihre Protokolle, die älter als ${LAEUFE_AUFBEWAHRUNG_TAGE} Tage sind.`,
    bereich: 'System → Jobs',
    standardPlan: { art: 'taeglich', uhrzeit: '03:20', wochentage: [] },
    async ausfuehren(ctx) {
      const weg = await sql`delete from core.job_laeufe
                             where gestartet_am < now() - make_interval(days => ${LAEUFE_AUFBEWAHRUNG_TAGE}) and status <> 'LAEUFT'
                             returning id`;
      ctx.log(`${weg.length} Lauf/Läufe älter als ${LAEUFE_AUFBEWAHRUNG_TAGE} Tage gelöscht.`);
      return weg.length ? `${weg.length} alte(r) Lauf/Läufe gelöscht` : 'nichts zu löschen';
    },
  },
  {
    id: 'core.mail.wiederholen',
    text: 'E-Mails nach vorübergehendem Fehler erneut senden',
    beschreibung: 'Sendet E-Mails, die wegen eines vorübergehenden Fehlers nicht hinausgingen (Netz oder Mailserver kurz nicht erreichbar, Zeitüberschreitung, '
      + `SMTP 4xx), automatisch erneut – höchstens ${AUTO_ABSTAENDE_MIN.length} Mal nach ${AUTO_ABSTAENDE_MIN.join(', ')} Minuten und nur innerhalb von 24 Stunden. `
      + 'Gelingt es nicht, steht die E-Mail als Störung im Arbeitsvorrat. Fehler der Einrichtung oder der Empfängeradresse werden nie wiederholt.',
    bereich: 'System → E-Mail',
    standardPlan: { art: 'intervall', minuten: 5 },
    async ausfuehren(ctx) {
      // spät geladen: mail-hooks.ts liest die Module (modules.ts) – kein Importkreis beim Start
      const { faelligeWiederholungen, autoWiederholen } = await import('./lib/mailauto.js');
      const ids = await faelligeWiederholungen();
      if (!ids.length) return ctx.leer();
      let ok = 0;
      for (const id of ids) {
        if (ctx.signal.aborted) break;
        const r = await autoWiederholen(id, ctx.von.name);
        ctx.log(`Eintrag ${id}: ${r.text}`, r.ok ? 'info' : 'warnung');
        if (r.ok) ok++;
      }
      return `${ok} von ${ids.length} E-Mail(s) erneut gesendet`;
    },
  },
  {
    id: 'core.kiverbrauch.abruf',
    text: 'Claude-Verbrauch abrufen',
    beschreibung: 'Holt für jede Anwendung mit eingetragenem Admin-Schlüssel den Token-Verbrauch der letzten 7 Tage einschließlich heute je API-Schlüssel von Anthropic (Administration → Einstellungen → <Anwendung> → Claude-Verbrauch). Anwendungen, deren Funktion „Täglicher Abruf“ abgeschaltet ist, werden übersprungen.',
    bereich: 'System → Claude-Verbrauch',
    standardPlan: { art: 'taeglich', uhrzeit: '04:47', wochentage: [] },
    async ausfuehren(ctx) {
      // spät geladen: lib/kiverbrauch.ts liest die Module (modules.ts) – kein Importkreis beim Start
      const { abrufen, automatischAbrufbar } = await import('./lib/kiverbrauch.js');
      const module = await automatischAbrufbar();
      if (!module.length) return ctx.leer();
      const fehler: string[] = [];
      for (const m of module) {
        try {
          const r = await abrufen(m, 7);
          ctx.log(`${m}: ${r.text}`);
        } catch (e) {
          fehler.push(m);
          ctx.log(`${m}: ${(e as Error).message}`, 'warnung');
        }
      }
      return fehler.length ? `${module.length - fehler.length} von ${module.length} Anwendung(en) abgerufen, Fehler: ${fehler.join(', ')}` : `${module.length} Anwendung(en) abgerufen`;
    },
  },
];
