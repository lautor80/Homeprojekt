/**
 * Arbeitsvorrat des Portals (#232, V2): offene Vorgänge aller Anwendungen an einer Stelle – auf der Startseite.
 *
 * Jedes Modul meldet seine Quellen an (ServerModule.arbeitsvorrat) und prüft dabei selbst, ob der Benutzer die
 * zugehörige App bedienen darf; ein eigenes Recht für den Arbeitsvorrat gibt es nicht. Der Kern steuert seine
 * eigenen Einträge bei (Administration). Abgeschaltete Funktionen liefern nichts, weil ihre Rechte fehlen (F1).
 *
 * Vorgabe: Jedes Ereignis, das jemand erledigen oder wissen muss, erscheint hier. Was heute noch fehlt, steht in
 * modules/tco/server/dashboard/ereignisquellen.ts und wird von server/test/arbeitsvorrat_absicherung.test.ts bewacht.
 */
import type { FastifyRequest } from 'fastify';
import { can } from '../auth.js';
import { sql } from '../db.js';
import { activeModules } from '../modules.js';
import { EXPORT_JOB, dumpVeraltet, exportHinweis } from '../backup-export.js';
import { dumps } from '../backup.js';
import { hinweisAufgaben } from './hinweise.js';

export interface Aufgabe {
  /** eindeutig über alle Module – beginnt mit einem Kürzel der Quelle (z. B. JT:, SCHADEN:, BACKUP_EXPORT) */
  key: string;
  /** Zuständigkeit, nach der gruppiert wird (z. B. Kassenwart, Hallenwart, Administration) */
  bereich: string;
  titel: string;
  text: string;
  /** YYYY-MM-DD – Eingang des Vorgangs */
  datum: string | null;
  icon: string;
  state: 'Information' | 'Critical' | 'Negative';
  /** Portalpfad zum Bearbeiten */
  pfad: string;
  betrag?: number;
  /** Kästchen am Eintrag: bestätigt die Erledigung (POST auf url mit body), der Eintrag verschwindet danach. url im Modul ohne /api/m/<modul>; mit /api/ beginnt eine vollständige Adresse. */
  erledigen?: { text: string; url: string; body: Record<string, unknown> };
  /** Upload „Überweisung an Einreicher“ (TC Oberthal): Zahlungsdaten und QR-Code im Popup */
  zahlung?: { id: number };
  /** Bearbeitung direkt am Eintrag: Das Modul zeigt dazu einen Knopf mit Dialog (WebModule.arbeitsvorratZusatz), z. B. art KUENDIGUNG */
  aktion?: { art: string; id: number };
  /** Unterpunkte (z. B. die einzelnen Buchungen zu „Heute n Hallenbuchungen“) */
  kinder?: Aufgabe[];
}

export interface AufgabenGruppe { modul: string; name: string; aufgaben: Aufgabe[] }

/** Einträge der Administration */
export async function kernAufgaben(req: FastifyRequest): Promise<Aufgabe[]> {
  const out: Aufgabe[] = [];
  // tägliche Sicherung in die Nextcloud: Job nicht eingeplant, fehlgeschlagen oder seit über 36 Stunden keine erfolgreiche
  if (can(req, 'core.backup:create')) {
    const [b] = await sql`select aktiv, letzter_fehler, letzte_meldung, to_char(letzter_lauf at time zone 'Europe/Berlin', 'YYYY-MM-DD') as lauf,
                                 (letzter_erfolg is null or letzter_erfolg < now() - interval '36 hours') as veraltet,
                                 to_char(letzter_erfolg at time zone 'Europe/Berlin', 'DD.MM.YYYY') as erfolg,
                                 coalesce((select j.eingeplant from core.jobs j where j.id = ${EXPORT_JOB}), true) as job
                            from core.backup_export where id = 1`;
    const h = b ? exportHinweis({ aktiv: !!b.aktiv, letzter_fehler: !!b.letzter_fehler, veraltet: !!b.veraltet, letzte_meldung: b.letzte_meldung, jobEingeplant: !!b.job, erfolg: b.erfolg }) : null;
    if (h) out.push({ key: 'BACKUP_EXPORT', bereich: 'Administration', icon: 'cloud', state: 'Negative', titel: h.titel, text: h.text, datum: b.lauf, pfad: h.pfad });
    // nächtliche Datenbank-Sicherung (pg_dump im Container „backup“): es gab schon Sicherungen, die jüngste ist aber älter als 36 Stunden
    const [juengste] = await dumps();
    if (dumpVeraltet(juengste?.geaendert)) {
      out.push({
        key: 'BACKUP_NACHT', bereich: 'Administration', icon: 'history', state: 'Negative', titel: 'Nächtliche Datenbank-Sicherung ist ausgeblieben',
        text: `Die jüngste Sicherung (${juengste.name}) ist älter als 36 Stunden – läuft der Container „backup“ noch? Sein Protokoll nennt den Grund.`,
        datum: juengste.geaendert.slice(0, 10), pfad: '/admin/sicherung',
      });
    }
  }
  // gemeldete Ereignisse des Kerns (V1), z. B. Störungen der Schnittstellen
  out.push(...await hinweisAufgaben(req, 'core'));
  return out;
}

/** Adressen der Aufgabe für die Startseite: „Erledigt“-Aufrufe eines Moduls laufen unter /api/m/<modul> */
function absolut(modul: string, a: Aufgabe): Aufgabe {
  return {
    ...a,
    // vollständige Adressen (Hinweise des Kerns, /api/…) bleiben, wie sie sind
    erledigen: a.erledigen ? { ...a.erledigen, url: a.erledigen.url.startsWith('/api/') ? a.erledigen.url : `/api/m/${modul}${a.erledigen.url}` } : undefined,
    kinder: a.kinder?.map((k) => absolut(modul, k)),
  };
}

/** Arbeitsvorrat des angemeldeten Benutzers über alle Anwendungen – Gruppen ohne Einträge entfallen */
export async function arbeitsvorratLesen(req: FastifyRequest): Promise<AufgabenGruppe[]> {
  const gruppen: AufgabenGruppe[] = [{ modul: 'core', name: 'Portal', aufgaben: await kernAufgaben(req) }];
  for (const m of activeModules()) {
    if (!m.arbeitsvorrat) continue;
    // Eine Quelle, die scheitert, darf die Startseite nicht leeren – die anderen Anwendungen bleiben sichtbar
    try {
      gruppen.push({ modul: m.id, name: m.name, aufgaben: (await m.arbeitsvorrat(req)).map((a) => absolut(m.id, a)) });
    } catch (e) {
      req.log.error(e, `Arbeitsvorrat des Moduls ${m.id} nicht lesbar`);
      gruppen.push({ modul: m.id, name: m.name, aufgaben: [{
        key: `AV_FEHLER:${m.id}`, bereich: 'Administration', icon: 'error', state: 'Negative', datum: null, pfad: '/',
        titel: `Arbeitsvorrat ${m.name} nicht lesbar`, text: 'Die Einträge dieser Anwendung konnten nicht ermittelt werden – Details stehen im Server-Log.',
      }] });
    }
  }
  return gruppen.filter((g) => g.aufgaben.length > 0);
}
