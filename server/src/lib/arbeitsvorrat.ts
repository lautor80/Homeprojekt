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
import crypto from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { can } from '../auth.js';
import { sql } from '../db.js';
import { activeModules } from '../modules.js';
import { EXPORT_JOB, dumpVeraltet, exportHinweis } from '../backup-export.js';
import { dokumentStaende, dumps } from '../backup.js';
import { HINWEIS_GESEHEN, hinweisAufgaben, hinweisGesehen } from './hinweise.js';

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
  /**
   * „als gelesen markieren“ (je Benutzer): setzt der Kern an jedem Eintrag, der kein Hinweis ist (Hinweise haben ihr
   * „gesehen“). stand = Prüfsumme des Inhalts – ändert sich der Eintrag, erscheint er wieder.
   */
  gelesen?: { stand: string };
}

export interface AufgabenGruppe { modul: string; name: string; aufgaben: Aufgabe[] }

/**
 * Hinweis zur Sicherung der Paperless-Dokumente: jüngster Tagesstand älter als 36 Stunden, oder die Paperless-Datenbank wird
 * nachts gesichert, Dokumente aber nicht (Ordner im Backup-Dienst nicht eingebunden, z. B. Portainer-Stack nicht aktualisiert).
 */
export function dokumenteHinweis(juengsterStand: string | undefined, paperlessDump: string | undefined, jetzt = Date.now()): { titel: string; text: string; datum: string } | null {
  if (juengsterStand && dumpVeraltet(juengsterStand, jetzt)) {
    return { titel: 'Sicherung der Paperless-Dokumente ist ausgeblieben', datum: juengsterStand.slice(0, 10),
      text: `Der jüngste Stand der Paperless-Dokumente (${juengsterStand.slice(0, 10)}) ist älter als 36 Stunden – das Protokoll des Containers „backup“ nennt den Grund.` };
  }
  if (!juengsterStand && paperlessDump && !dumpVeraltet(paperlessDump, jetzt)) {
    return { titel: 'Paperless-Dokumente werden nicht gesichert', datum: paperlessDump.slice(0, 10),
      text: 'Die Paperless-Datenbank wird nachts gesichert, die Dokumente selbst nicht. Den Backup-Dienst mit der aktuellen Stack-Datei neu bereitstellen (Ordner media wird eingebunden).' };
  }
  return null;
}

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
    const alleDumps = await dumps();
    const [juengste] = alleDumps;
    if (dumpVeraltet(juengste?.geaendert)) {
      out.push({
        key: 'BACKUP_NACHT', bereich: 'Administration', icon: 'history', state: 'Negative', titel: 'Nächtliche Datenbank-Sicherung ist ausgeblieben',
        text: `Die jüngste Sicherung (${juengste.name}) ist älter als 36 Stunden – läuft der Container „backup“ noch? Sein Protokoll nennt den Grund.`,
        datum: juengste.geaendert.slice(0, 10), pfad: '/admin/sicherung',
      });
    }
    // Paperless-Dokumente (Tagesstände im Sicherungsordner): ausgeblieben, oder Paperless-Datenbank wird gesichert, die Dokumente nicht
    const [dok] = await dokumentStaende();
    const paperlessDb = alleDumps.find((x) => x.name.startsWith('paperless_'));
    const hd = dokumenteHinweis(dok?.zeit, paperlessDb?.geaendert);
    if (hd) out.push({ key: 'BACKUP_DOKUMENTE', bereich: 'Administration', icon: 'documents', state: 'Negative', titel: hd.titel, text: hd.text, datum: hd.datum, pfad: '/admin/sicherung' });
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

/** Hinweis mit eigenem „gesehen“ (core.hinweise) – dafür gibt es kein „gelesen“ je Benutzer */
const istHinweis = (a: Aufgabe) => a.erledigen?.url === HINWEIS_GESEHEN;

/** Prüfsumme des Inhalts: Titel, Text, Datum, Betrag und die Unterpunkte (neue Buchung → Eintrag erscheint wieder) */
function stand(a: Aufgabe): string {
  const teile = [a.titel, a.text, a.datum ?? '', a.betrag ?? '', ...(a.kinder ?? []).map((k) => `${k.key}=${stand(k)}`)];
  return crypto.createHash('sha256').update(JSON.stringify(teile)).digest('hex').slice(0, 24);
}

/** „gelesen“ je Benutzer gibt es nur für angemeldete Personen, nicht für API-Schlüssel */
const leser = (req: FastifyRequest): string | null => (req.user && !req.user.apiKey ? req.user.id : null);

/**
 * Gelesene Einträge des Benutzers ausblenden, die übrigen mit „gelesen“ versehen. Ein Eintrag, dessen Unterpunkte alle
 * gelesen sind, entfällt ebenfalls. Unterpunkte eines Hinweises bleiben unberührt (sie haben ihr „gesehen“).
 */
function gelesenAnwenden(liste: Aufgabe[], gelesen: Map<string, string>): Aufgabe[] {
  const out: Aufgabe[] = [];
  for (const a of liste) {
    if (istHinweis(a)) { out.push(a); continue; }
    const s = stand(a);
    if (gelesen.get(a.key) === s) continue;
    if (a.kinder?.length) {
      const kinder = gelesenAnwenden(a.kinder, gelesen);
      if (!kinder.length) continue;
      out.push({ ...a, kinder, gelesen: { stand: s } });
    } else out.push({ ...a, gelesen: { stand: s } });
  }
  return out;
}

/** alle Schlüssel einer Liste samt Unterpunkten */
const alleKeys = (l: Aufgabe[]): string[] => l.flatMap((a) => [a.key, ...alleKeys(a.kinder ?? [])]);

/** Arbeitsvorrat des angemeldeten Benutzers über alle Anwendungen – Gruppen ohne Einträge entfallen */
export async function arbeitsvorratLesen(req: FastifyRequest): Promise<AufgabenGruppe[]> {
  const gruppen = await arbeitsvorratRoh(req);
  const uid = leser(req);
  if (!uid) return gruppen;
  const rows = await sql`select key, stand from core.arbeitsvorrat_gelesen where user_id = ${uid}`;
  const gelesen = new Map(rows.map((r) => [r.key as string, r.stand as string]));
  // Markierungen zu Einträgen, die es nicht mehr gibt, abräumen – nicht, wenn eine Anwendung gerade nicht lesbar war
  if (gelesen.size && !gruppen.some((g) => g.aufgaben.some((a) => a.key.startsWith('AV_FEHLER:')))) {
    const da = new Set(alleKeys(gruppen.flatMap((g) => g.aufgaben)));
    const weg = [...gelesen.keys()].filter((k) => !da.has(k));
    if (weg.length) await sql`delete from core.arbeitsvorrat_gelesen where user_id = ${uid} and key = any(${weg})`;
  }
  return gruppen.map((g) => ({ ...g, aufgaben: gelesenAnwenden(g.aufgaben, gelesen) })).filter((g) => g.aufgaben.length > 0);
}

/** Einträge als gelesen markieren (je Benutzer) – ändert sich ein Eintrag später, erscheint er wieder */
export async function gelesenMarkieren(req: FastifyRequest, eintraege: { key: string; stand: string }[]): Promise<number> {
  const uid = leser(req);
  if (!uid || !eintraege.length) return 0;
  const keys = eintraege.map((e) => e.key);
  const staende = eintraege.map((e) => e.stand);
  await sql`insert into core.arbeitsvorrat_gelesen (user_id, key, stand)
            select ${uid}::uuid, k, s from unnest(${keys}::text[], ${staende}::text[]) as t(k, s)
            on conflict (user_id, key) do update set stand = excluded.stand, gelesen_am = now()`;
  return eintraege.length;
}

/**
 * „Alle als gelesen markieren“ auf der Startseite – für alle Anwendungen oder nur den Block einer Anwendung (modul).
 * Hinweise werden „gesehen“ bestätigt (wie das Kästchen „alle gesehen“), alle übrigen Einträge für diesen Benutzer als
 * gelesen markiert. Fachliche Erledigungen (freigeben, überwiesen …) löst das nicht aus – die Einträge sind nur ausgeblendet.
 */
export async function alleGelesen(req: FastifyRequest, modul?: string): Promise<number> {
  const gruppen = (await arbeitsvorratLesen(req)).filter((g) => !modul || g.modul === modul);
  let n = 0;
  const markieren: { key: string; stand: string }[] = [];
  const hinweise: Record<string, unknown>[] = [];
  const sammeln = (l: Aufgabe[]) => {
    for (const a of l) {
      if (istHinweis(a)) { hinweise.push(a.erledigen!.body); continue; }
      if (a.gelesen) markieren.push({ key: a.key, stand: a.gelesen.stand });
    }
  };
  for (const g of gruppen) sammeln(g.aufgaben);
  for (const b of hinweise) n += await hinweisGesehen(req, b as Parameters<typeof hinweisGesehen>[1]);
  n += await gelesenMarkieren(req, markieren);
  return n;
}

/** Arbeitsvorrat aller Anwendungen ohne Berücksichtigung von „gelesen“ */
async function arbeitsvorratRoh(req: FastifyRequest): Promise<AufgabenGruppe[]> {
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
