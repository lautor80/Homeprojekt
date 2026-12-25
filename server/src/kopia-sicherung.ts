import { spawn } from 'node:child_process';
import { PassThrough, type Readable } from 'node:stream';
import postgres from 'postgres';
import { config } from './config.js';
import { sql, type Tx } from './db.js';
import { BusinessError } from './errors.js';
import { Kopia, ORDNER_VERBOTEN, type KopiaZiel, type Stand } from './lib/kopia.js';
import { nextcloudZugang } from './lib/nextcloud.js';
import { WebDav } from './lib/webdav.js';
import { wartung } from './wartung.js';

/**
 * Sicherung mit Delta-Load (Kopia) – Administration → System → Sicherung, docs/portal/sicherung-kopia.md.
 *
 * Ablauf einer Sicherung:
 *  1. In einer lesenden Transaktion (repeatable read) einen Schnappschuss der Datenbank festhalten und darin je Tabelle die
 *     Zeilen zählen – das sind die Sollwerte für die spätere Prüfung.
 *  2. pg_dump schreibt genau diesen Schnappschuss als Abzug (Format custom, ungepackt – gepackt würde jede kleine Änderung
 *     den ganzen Rest verschieben und Kopia fände keine gleichen Blöcke mehr) und reicht ihn als Strom an Kopia weiter.
 *  3. Kopia lädt nur neue Blöcke hoch und wendet die Aufbewahrung an (Tage/Wochen/Monate).
 *  4. Danach – der Stand ist schon vermerkt – räumt Kopia nicht mehr benötigte Blöcke auf.
 * Prüfung (wöchentlich): Stichprobe der Blöcke zurückladen und den jüngsten Stand in eine eigene Prüf-Datenbank einspielen,
 * Zeilen und Migrationen vergleichen, Prüf-Datenbank wieder löschen – die echte Datenbank bleibt unberührt.
 * Rücksicherung: erst ein Sicherheitsstand von jetzt, dann Wartungsmodus und in **einer** Transaktion alles ersetzen
 * (misslingt etwas, bleibt der alte Stand), danach Neustart des Servers.
 */

export interface KopiaCfg {
  aktiv: boolean; ordner: string; passwort: string; passwort_hinterlegt_von: string | null; passwort_hinterlegt_am: string | null;
  behalten_tage: number; behalten_wochen: number; behalten_monate: number; pruef_prozent: number; mit_aenderungsbelegen: boolean; repository_id: string | null;
}

export type SicherungsArt = 'taeglich' | 'hand' | 'vor-ruecksicherung';
type Log = (text: string, stufe?: 'info' | 'warnung') => void;
const still: Log = () => undefined;

/** Tabellen, deren Inhalt mit „ohne Änderungsbelege“ nicht gesichert wird (Struktur bleibt) */
export const AENDERUNGSBELEGE = ['core.change_header', 'core.change_item'];
export const PRUEF_DB = 'portal_pruefung';

export async function cfgLesen(db: Tx = sql as unknown as Tx): Promise<KopiaCfg> {
  const [c] = await db`select aktiv, ordner, passwort, passwort_hinterlegt_von, passwort_hinterlegt_am, behalten_tage, behalten_wochen, behalten_monate,
                              pruef_prozent::float8 as pruef_prozent, mit_aenderungsbelegen, repository_id
                         from core.kopia_sicherung where id = 1`;
  return { ...(c as unknown as KopiaCfg), passwort_hinterlegt_am: c?.passwort_hinterlegt_am ? new Date(c.passwort_hinterlegt_am as string).toISOString() : null };
}

/** was für eine Sicherung noch fehlt (leer = bereit) */
export function cfgFehlt(c: KopiaCfg, nc: { url: string; benutzer: string; passwort: string } | null): string[] {
  const f: string[] = [];
  if (!process.env.KOPIA_TEST_PFAD && (!nc?.url || !nc.benutzer || !nc.passwort)) f.push('Nextcloud-Anbindung (Administration → Schnittstellen → Nextcloud)');
  if (!c.ordner.trim() || c.ordner.includes('..') || ORDNER_VERBOTEN.test(c.ordner)) f.push('Zielordner (ohne % # ? \\)');
  if ((c.passwort ?? '').length < 12) f.push('Sicherungs-Passwort (mindestens 12 Zeichen)');
  if (!c.passwort_hinterlegt_am) f.push('Bestätigung, dass das Passwort außerhalb des Portals aufbewahrt ist');
  return f;
}

/** Ziel: die Nextcloud-Anbindung; für Tests (KOPIA_TEST_PFAD) ein Ordner im Dateisystem */
export async function kopiaFuer(c: KopiaCfg): Promise<Kopia> {
  if (process.env.KOPIA_TEST_PFAD) return new Kopia({ art: 'dateisystem', pfad: process.env.KOPIA_TEST_PFAD }, c.passwort);
  const nc = await nextcloudZugang();
  const fehlt = cfgFehlt(c, nc);
  if (fehlt.length) throw new BusinessError(`Sicherung nicht vollständig eingerichtet – es fehlt: ${fehlt.join(', ')}.`);
  const ziel: KopiaZiel = { art: 'webdav', url: nc.url, benutzer: nc.benutzer, passwort: nc.passwort, ordner: c.ordner };
  return new Kopia(ziel, c.passwort);
}

/** Zielordner in der Nextcloud anlegen (Kopia legt nur die Unterordner selbst an) */
async function zielordnerAnlegen(c: KopiaCfg): Promise<void> {
  if (process.env.KOPIA_TEST_PFAD) {
    const fs = await import('node:fs/promises');
    await fs.mkdir(process.env.KOPIA_TEST_PFAD, { recursive: true });
    return;
  }
  const nc = await nextcloudZugang();
  const d = new WebDav(nc.url, nc.benutzer, nc.passwort, 60_000);
  await d.ordnerAnlegen(c.ordner);
}

// ---------------------------------------------------------------- Datenbank-Programme (pg_dump, pg_restore, psql)
/** Verbindungsangaben als Umgebung – das Kennwort steht so nicht in der Prozessliste */
export function pgEnv(datenbank?: string): NodeJS.ProcessEnv {
  const u = new URL(config.databaseUrl);
  return {
    PATH: process.env.PATH, TZ: process.env.TZ, PGHOST: u.hostname, PGPORT: u.port || '5432', PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: datenbank ?? decodeURIComponent(u.pathname.replace(/^\//, '')), PGAPPNAME: 'portal-sicherung',
    ...(u.searchParams.get('sslmode') ? { PGSSLMODE: u.searchParams.get('sslmode')! } : {}),
  };
}

interface Programm { fertig: Promise<void>; stdout: Readable; stdin: NodeJS.WritableStream | null; kill: () => void }
function programm(bin: string, args: string[], o: { env?: NodeJS.ProcessEnv; stdin?: boolean } = {}): Programm {
  const k = spawn(bin, args, { env: o.env ?? pgEnv(), stdio: [o.stdin ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
  let err = '';
  k.stderr!.on('data', (d) => { err = (err + d).slice(-8000); });
  k.stdin?.on('error', () => undefined);
  const fertig = new Promise<void>((ok, fehler) => {
    k.on('error', (e) => fehler((e as NodeJS.ErrnoException).code === 'ENOENT' ? new BusinessError(`Das Programm ${bin} fehlt auf dem Server.`) : e));
    k.on('close', (code) => (code === 0 ? ok() : fehler(new BusinessError(`${bin} ist gescheitert: ${err.trim().split('\n').slice(-3).join(' ') || `Rückgabewert ${code}`}`))));
  });
  fertig.catch(() => undefined);
  // beenden und die Ausgabe leerlaufen lassen (sonst käme an einem verstopften Rohr nie „close“)
  return { fertig, stdout: k.stdout!, stdin: k.stdin, kill: () => { k.kill('SIGTERM'); k.stdout!.unpipe(); k.stdout!.resume(); } };
}

/**
 * Mehrere Programme hintereinander (Kopia → pg_restore → psql): scheitert eines, werden alle anderen beendet. Sonst bliebe
 * z. B. Kopia für immer an einem Rohr hängen, das niemand mehr liest. Gemeldet wird der erste Fehler (die eigentliche Ursache).
 */
async function kette(ab: AbortController, programme: Programm[], teile: Promise<unknown>[]): Promise<void> {
  let erster: unknown;
  const stopp = (e: unknown) => {
    if (erster === undefined) { erster = e ?? new Error('abgebrochen'); ab.abort(); for (const pr of programme) pr.kill(); }
  };
  await Promise.allSettled(teile.map((t) => t.catch(stopp)));
  if (erster !== undefined) throw erster;
}

/** Hauptversion eines PostgreSQL-Programms bzw. des Servers */
async function pgVersionen(): Promise<{ programm: number; server: number }> {
  const aus = await new Promise<string>((ok, fehler) => {
    const k = spawn('pg_restore', ['--version'], { stdio: ['ignore', 'pipe', 'ignore'] });
    let t = '';
    k.stdout.on('data', (d) => { t += d; });
    k.on('error', () => fehler(new BusinessError('Das Programm pg_restore fehlt auf dem Server.')));
    k.on('close', () => ok(t));
  });
  const [{ v }] = await sql`select current_setting('server_version_num')::int / 10000 as v`;
  return { programm: Number(/\(PostgreSQL\) (\d+)/.exec(aus)?.[1] ?? 0), server: Number(v) };
}

/** Ein Abzug neuerer Programme lässt sich nicht in einen älteren Server einspielen – das vorher klar sagen */
export function pgPasst(v: { programm: number; server: number }): string | null {
  return v.programm > v.server
    ? `Die Datenbank-Programme im Portal (PostgreSQL ${v.programm}) sind neuer als der Datenbankserver (PostgreSQL ${v.server}). Zurücksichern geht nur mit gleicher Hauptversion.`
    : null;
}

// ---------------------------------------------------------------- Zählen
/** alle Tabellen der Anwendung (ohne System-Schemas) */
async function tabellenListe(db: postgres.Sql): Promise<string[]> {
  const r = await db`select quote_ident(n.nspname) || '.' || quote_ident(c.relname) as voll, n.nspname || '.' || c.relname as name
                       from pg_class c join pg_namespace n on n.oid = c.relnamespace
                      where c.relkind in ('r', 'p') and not c.relispartition
                        and n.nspname not like 'pg\\_%' and n.nspname <> 'information_schema'
                      order by 2`;
  return r.map((x: postgres.Row) => `${x.voll as string}\t${x.name as string}`);
}

/** Zeilen je Tabelle (exakt) und angewandte Migrationen */
export async function zaehlen(db: postgres.Sql): Promise<{ tabellen: Record<string, number>; migrationen: number }> {
  const tabellen: Record<string, number> = {};
  for (const t of await tabellenListe(db)) {
    const [voll, name] = t.split('\t');
    const [{ n }] = await db.unsafe(`select count(*)::bigint as n from ${voll}`);
    tabellen[name] = Number(n);
  }
  const m = await db`select count(*)::int as n from public.schema_migrations`.catch(() => [{ n: 0 }]);
  return { tabellen, migrationen: Number(m[0]?.n ?? 0) };
}

/** Abweichungen zwischen Soll (beim Sichern gezählt) und Ist (in der Prüf-Datenbank) */
export function vergleichen(soll: Record<string, number>, ist: Record<string, number>, ohne: string[] = []): string[] {
  const out: string[] = [];
  for (const [t, n] of Object.entries(soll)) {
    const erwartet = ohne.includes(t) ? 0 : n;
    if (!(t in ist)) out.push(`${t} fehlt`);
    else if (ist[t] !== erwartet) out.push(`${t}: ${ist[t]} statt ${erwartet} Zeilen`);
  }
  for (const t of Object.keys(ist)) if (!(t in soll)) out.push(`${t} ist zusätzlich vorhanden`);
  return out;
}

// ---------------------------------------------------------------- Läufe
let laeuft: string | null = null;
export const laufendeArbeit = () => laeuft;

async function exklusiv<T>(was: string, fn: () => Promise<T>): Promise<T> {
  if (laeuft) throw new BusinessError(`Es läuft bereits: ${laeuft}. Bitte warten, bis es fertig ist.`, 409);
  laeuft = was;
  try { return await fn(); } finally { laeuft = null; }
}

async function laufBeginnen(art: string, ausloeser: 'JOB' | 'HAND', von: string): Promise<number> {
  const [r] = await sql`insert into core.kopia_laeufe (art, ausloeser, von) values (${art}, ${ausloeser}, ${von}) returning id`;
  return Number(r.id);
}
async function laufBeenden(id: number, start: number, w: { ok: boolean; meldung: string; snapshot_id?: string | null; gesamt?: number | null; neu?: number | null; details?: unknown }) {
  await sql`update core.kopia_laeufe set beendet_am = now(), ok = ${w.ok}, meldung = ${w.meldung}, snapshot_id = coalesce(${w.snapshot_id ?? null}, snapshot_id),
                   gesamt_bytes = ${w.gesamt ?? null}, neu_bytes = ${w.neu ?? null}, dauer_s = ${Math.round((Date.now() - start) / 1000)},
                   details = ${sql.json((w.details ?? {}) as postgres.JSONValue)}
             where id = ${id}`.catch(() => undefined);
}

/** Zeilen aller Tabellen; Tabellen in `ohne` zählen nicht (ihr Inhalt wird nicht gesichert) */
export const summe = (t: Record<string, number>, ohne: string[] = []) => Object.entries(t).reduce((a, [k, n]) => a + (ohne.includes(k) ? 0 : n), 0);
const mb = (n: number) => `${(n / 1024 / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`;
const TAG: Record<SicherungsArt, string> = { taeglich: 'taeglich', hand: 'von-hand', 'vor-ruecksicherung': 'vor-ruecksicherung' };

/** ein Stand: Abzug der Datenbank mit Kopia sichern */
export async function sicherungAusfuehren(o: { art: SicherungsArt; von: string; ausloeser: 'JOB' | 'HAND'; log?: Log; signal?: AbortSignal }) {
  return exklusiv('Sicherung', () => sicherungIntern(o));
}

async function sicherungIntern(o: { art: SicherungsArt; von: string; ausloeser: 'JOB' | 'HAND'; log?: Log; signal?: AbortSignal }) {
  const log = o.log ?? still;
  const c = await cfgLesen();
  const kopia = await kopiaFuer(c);
  const start = Date.now();
  const id = await laufBeginnen('SICHERUNG', o.ausloeser, o.von);
  try {
    await zielordnerAnlegen(c);
    const r = await kopia.verbinden(true);
    if (r.neu) log(`Neue Sicherungsablage in ${c.ordner} angelegt.`);
    if (r.id && r.id !== c.repository_id) await sql`update core.kopia_sicherung set repository_id = ${r.id} where id = 1`;
    await kopia.richtlinie({ tage: c.behalten_tage, wochen: c.behalten_wochen, monate: c.behalten_monate });
    const vorher = await kopia.belegt();
    log('Datenbank wird gelesen und übertragen …');
    const ohne = c.mit_aenderungsbelegen ? [] : AENDERUNGSBELEGE;
    // ein Schnappschuss für Zählen und Abzug: pg_dump liest mit --snapshot genau den Stand dieser Transaktion
    const ergebnis = await sql.begin('isolation level repeatable read read only', async (tx) => {
      const [{ s }] = await tx`select pg_export_snapshot() as s`;
      const z = await zaehlen(tx as unknown as postgres.Sql);
      const dump = programm('pg_dump', ['--format=custom', '--compress=0', '--no-owner', `--snapshot=${s as string}`, ...ohne.map((t) => `--exclude-table-data=${t}`)]);
      let stand: { id: string; groesse: number };
      try {
        stand = await kopia.sichern(dump.stdout, {
          beschreibung: `Portal ${new Date().toLocaleString('de-DE', { timeZone: 'Europe/Berlin' })} (${o.von})`,
          // Sollwerte reisen mit dem Stand: so lässt er sich auch prüfen, wenn die Läufe im Portal fehlen (neuer Server)
          tags: { art: TAG[o.art], tabellen: String(Object.keys(z.tabellen).length), zeilen: String(summe(z.tabellen, ohne)), migrationen: String(z.migrationen) },
          signal: o.signal,
        });
      } catch (e) { dump.kill(); throw e; }
      try {
        await dump.fertig;
      } catch (e) {
        // Abzug unvollständig: diesen Stand wieder entfernen, sonst sähe er aus wie eine gültige Sicherung
        await kopia.loeschen(stand.id).catch(() => undefined);
        throw e;
      }
      return { stand, z };
    });
    const nachher = await kopia.belegt();
    const neu = Math.max(0, nachher - vorher);
    const zeilen = Object.values(ergebnis.z.tabellen).reduce((a, b) => a + b, 0);
    const meldung = `Stand gesichert: ${mb(ergebnis.stand.groesse)} Abzug, davon ${mb(neu)} neu übertragen; ${Object.keys(ergebnis.z.tabellen).length} Tabellen, `
      + `${zeilen.toLocaleString('de-DE')} Datensätze, ${Math.round((Date.now() - start) / 1000)} s. Belegt im Ziel: ${mb(nachher)}.`;
    log(meldung);
    await laufBeenden(id, start, {
      ok: true, meldung, snapshot_id: ergebnis.stand.id, gesamt: ergebnis.stand.groesse, neu,
      details: { tabellen: ergebnis.z.tabellen, migrationen: ergebnis.z.migrationen, ohne, belegt: nachher, art: o.art },
    });
    standCache = null;
    // Aufräumen erst, wenn der Stand sicher ist: Misslingt es, bleibt die Sicherung gültig und der nächste Lauf holt es nach
    if (o.art !== 'vor-ruecksicherung') {
      try { await kopia.wartung(true); log('Nicht mehr benötigte Blöcke aufgeräumt.'); } catch (e) { log(`Aufräumen nicht abgeschlossen (die Sicherung ist gültig): ${(e as Error).message}`, 'warnung'); }
    }
    return { id: ergebnis.stand.id, groesse: ergebnis.stand.groesse, neu, belegt: nachher, text: meldung };
  } catch (e) {
    const meldung = (e as Error).message;
    await laufBeenden(id, start, { ok: false, meldung });
    throw e instanceof BusinessError ? e : new BusinessError(meldung);
  }
}

// ---------------------------------------------------------------- Stände (mit kurzem Zwischenspeicher – jede Liste fragt die Nextcloud)
let standCache: { zeit: number; staende: Stand[] } | null = null;
/** zuletzt gelesene Stände, ohne die Nextcloud zu fragen (null = noch nie gelesen) */
export const staendeGemerkt = (): Stand[] | null => standCache?.staende ?? null;
export async function staende(frisch = false): Promise<Stand[]> {
  if (!frisch && standCache && Date.now() - standCache.zeit < 120_000) return standCache.staende;
  const c = await cfgLesen();
  const k = await kopiaFuer(c);
  await k.verbinden(false);
  const s = await k.staende();
  standCache = { zeit: Date.now(), staende: s };
  return s;
}
async function standFinden(k: Kopia, id?: string): Promise<Stand> {
  const s = await k.staende();
  const st = id ? s.find((x) => x.id === id) : s[0];
  if (!st) throw new BusinessError(id ? 'Diesen Stand gibt es nicht (mehr).' : 'Es gibt noch keinen gesicherten Stand.', 404);
  return st;
}
async function sollWerte(snapshotId: string): Promise<{ tabellen: Record<string, number>; migrationen: number; ohne: string[] } | null> {
  const [r] = await sql`select details from core.kopia_laeufe where art = 'SICHERUNG' and ok and snapshot_id = ${snapshotId} order by id desc limit 1`;
  const d = r?.details as { tabellen?: Record<string, number>; migrationen?: number; ohne?: string[] } | undefined;
  return d?.tabellen ? { tabellen: d.tabellen, migrationen: d.migrationen ?? 0, ohne: d.ohne ?? [] } : null;
}

/** Abzug eines Stands in einen Strom (Herunterladen) */
export async function standLesen(id: string, ziel: NodeJS.WritableStream & import('node:stream').Writable): Promise<void> {
  const c = await cfgLesen();
  const k = await kopiaFuer(c);
  await k.verbinden(false);
  await k.lesen(await standFinden(k, id), ziel);
}

// ---------------------------------------------------------------- Prüfen
/** Stichprobe der Blöcke und Rücksicherungstest des jüngsten Stands in die Prüf-Datenbank */
export async function pruefungAusfuehren(o: { von: string; ausloeser: 'JOB' | 'HAND'; mitTest?: boolean; log?: Log }) {
  return exklusiv('Prüfung', async () => {
    const log = o.log ?? still;
    const c = await cfgLesen();
    const k = await kopiaFuer(c);
    const start = Date.now();
    const id = await laufBeginnen('PRUEFUNG', o.ausloeser, o.von);
    try {
      await k.verbinden(false);
      const p = await k.pruefen(c.pruef_prozent);
      const meldung = p.fehler
        ? `Stichprobe (${c.pruef_prozent} %): ${p.fehler} Fehler – die Sicherungsablage ist beschädigt.`
        : `Stichprobe (${c.pruef_prozent} %): ${mb(p.gelesen)} zurückgeladen, keine Fehler.`;
      log(meldung, p.fehler ? 'warnung' : 'info');
      await laufBeenden(id, start, { ok: !p.fehler, meldung, details: p });
      if (p.fehler) throw new BusinessError(meldung);
    } catch (e) {
      await laufBeenden(id, start, { ok: false, meldung: (e as Error).message });
      throw e;
    }
    return o.mitTest === false ? { text: 'Stichprobe ohne Fehler.' } : testIntern({ von: o.von, ausloeser: o.ausloeser, log, k });
  });
}

/** Rücksicherungstest: Stand in eine eigene Datenbank einspielen, zählen, vergleichen, wieder löschen */
export async function testAusfuehren(o: { von: string; ausloeser: 'JOB' | 'HAND'; standId?: string; log?: Log }) {
  return exklusiv('Rücksicherungstest', async () => {
    const c = await cfgLesen();
    const k = await kopiaFuer(c);
    await k.verbinden(false);
    return testIntern({ ...o, k });
  });
}

async function pruefDbWeg() {
  await sql.unsafe(`drop database if exists ${PRUEF_DB} with (force)`);
}

async function testIntern(o: { von: string; ausloeser: 'JOB' | 'HAND'; standId?: string; log?: Log; k: Kopia }) {
  const log = o.log ?? still;
  const start = Date.now();
  const id = await laufBeginnen('TEST', o.ausloeser, o.von);
  let stand: Stand | null = null;
  try {
    stand = await standFinden(o.k, o.standId);
    const passt = pgPasst(await pgVersionen());
    if (passt) throw new BusinessError(passt);
    log(`Rücksicherungstest mit dem Stand vom ${new Date(stand.start).toLocaleString('de-DE', { timeZone: 'Europe/Berlin' })} in die Prüf-Datenbank ${PRUEF_DB} …`);
    await pruefDbWeg();
    await sql.unsafe(`create database ${PRUEF_DB}`);
    const rest = programm('pg_restore', ['--no-owner', '--exit-on-error', `--dbname=${PRUEF_DB}`], { env: pgEnv(PRUEF_DB), stdin: true });
    const rohr = new PassThrough();
    rohr.pipe(rest.stdin as NodeJS.WritableStream);
    const ab = new AbortController();
    await kette(ab, [rest], [o.k.lesen(stand, rohr, ab.signal), rest.fertig]);
    const u = new URL(config.databaseUrl);
    u.pathname = `/${PRUEF_DB}`;
    const db = postgres(u.toString(), { max: 1, onnotice: () => {} });
    let ist: Awaited<ReturnType<typeof zaehlen>>;
    try { ist = await zaehlen(db); } finally { await db.end({ timeout: 5 }); }
    const soll = await sollWerte(stand.id);
    const zeilen = Object.values(ist.tabellen).reduce((a, b) => a + b, 0);
    let abw: string[] = [];
    if (soll) {
      abw = vergleichen(soll.tabellen, ist.tabellen, soll.ohne);
      if (soll.migrationen !== ist.migrationen) abw.push(`Migrationen: ${ist.migrationen} statt ${soll.migrationen}`);
    } else if (stand.tags.zeilen) {
      // keine Läufe zu diesem Stand im Portal (z. B. neuer Server): Summen aus dem Stand selbst
      if (Number(stand.tags.tabellen) !== Object.keys(ist.tabellen).length) abw.push(`Tabellen: ${Object.keys(ist.tabellen).length} statt ${stand.tags.tabellen}`);
      if (Number(stand.tags.zeilen) !== zeilen) abw.push(`Datensätze: ${zeilen} statt ${stand.tags.zeilen}`);
      if (Number(stand.tags.migrationen) !== ist.migrationen) abw.push(`Migrationen: ${ist.migrationen} statt ${stand.tags.migrationen}`);
    }
    const ok = abw.length === 0;
    const meldung = ok
      ? `Rücksicherungstest bestanden: ${Object.keys(ist.tabellen).length} Tabellen, ${zeilen.toLocaleString('de-DE')} Datensätze, ${ist.migrationen} Migrationen`
        + `${soll ? ' – alles wie beim Sichern gezählt' : stand.tags.zeilen ? ' – Summen wie beim Sichern gezählt' : ' (keine Sollwerte zu diesem Stand vorhanden, nur eingespielt)'}; ${Math.round((Date.now() - start) / 1000)} s.`
      : `Rücksicherungstest mit Abweichungen (${abw.length}): ${abw.slice(0, 6).join('; ')}${abw.length > 6 ? ' …' : ''}`;
    log(meldung, ok ? 'info' : 'warnung');
    await laufBeenden(id, start, { ok, meldung, snapshot_id: stand.id, gesamt: stand.groesse, details: { abweichungen: abw, tabellen: Object.keys(ist.tabellen).length, zeilen, migrationen: ist.migrationen } });
    if (!ok) throw new BusinessError(meldung);
    return { text: meldung };
  } catch (e) {
    await laufBeenden(id, start, { ok: false, meldung: (e as Error).message, snapshot_id: stand?.id ?? null });
    throw e instanceof BusinessError ? e : new BusinessError((e as Error).message);
  } finally {
    await pruefDbWeg().catch(() => undefined);
  }
}

// ---------------------------------------------------------------- Rücksicherung ins Produktivsystem
const lit = (v: unknown) => (v === null || v === undefined ? 'null' : `'${String(v).replace(/'/g, "''")}'`);

/**
 * SQL vor dem Abzug: alles entfernen, was der Abzug nicht kennt (Tabellen neuerer Migrationen, Schemas inaktiver Module) –
 * wie restore.sh. Läuft mit dem Abzug in einer Transaktion.
 */
export function vorspann(schemas: string[]): string {
  return ['set client_min_messages = warning;', "set lock_timeout = '120s';", ...schemas.map((s) => `drop schema if exists "${s.replace(/"/g, '""')}" cascade;`),
    'drop table if exists public.schema_migrations cascade;', ''].join('\n');
}

/**
 * SQL nach dem Abzug: die Einrichtung der Sicherung und das Protokoll der Läufe bleiben wie vor der Rücksicherung (beides
 * beschreibt die Ablage in der Nextcloud, nicht den Datenstand), der Lauf wird vermerkt.
 */
export function nachspann(c: KopiaCfg, lauf: { von: string; stand: Stand; sicherheit: string; laeufe?: unknown[] }): string {
  const spalten = 'id, art, ausloeser, von, gestartet_am, beendet_am, ok, snapshot_id, gesamt_bytes, neu_bytes, dauer_s, meldung, details';
  const protokoll = lauf.laeufe ? `
delete from core.kopia_laeufe;
insert into core.kopia_laeufe (${spalten}) select ${spalten} from jsonb_populate_recordset(null::core.kopia_laeufe, ${lit(JSON.stringify(lauf.laeufe))}::jsonb);
select setval(pg_get_serial_sequence('core.kopia_laeufe', 'id'), coalesce((select max(id) from core.kopia_laeufe), 0) + 1, false);` : '';
  const meldung = `Zurückgesichert: Stand vom ${new Date(lauf.stand.start).toLocaleString('de-DE', { timeZone: 'Europe/Berlin' })}. Sicherheitsstand davor: ${lauf.sicherheit}.`;
  return `
update core.kopia_sicherung set aktiv = ${c.aktiv}, ordner = ${lit(c.ordner)}, passwort = ${lit(c.passwort)}, passwort_hinterlegt_von = ${lit(c.passwort_hinterlegt_von)},
  passwort_hinterlegt_am = ${lit(c.passwort_hinterlegt_am)}, behalten_tage = ${c.behalten_tage}, behalten_wochen = ${c.behalten_wochen}, behalten_monate = ${c.behalten_monate},
  pruef_prozent = ${Number(c.pruef_prozent)}, mit_aenderungsbelegen = ${c.mit_aenderungsbelegen}, repository_id = ${lit(c.repository_id)} where id = 1;${protokoll}
insert into core.kopia_laeufe (art, ausloeser, von, beendet_am, ok, snapshot_id, gesamt_bytes, meldung)
  values ('RUECKSICHERUNG', 'HAND', ${lit(lauf.von)}, now(), true, ${lit(lauf.stand.id)}, ${lauf.stand.groesse}, ${lit(meldung)});
delete from core.kopia_laeufe where ok is null;
delete from core.sessions;
delete from core.sperren;
`;
}

let neustart: () => void = () => { setTimeout(() => process.exit(0), 1500); };
/** für Tests: Neustart nach der Rücksicherung ersetzen */
export function neustartSetzen(fn: () => void) { neustart = fn; }

/**
 * Ganze Datenbank auf einen Stand zurücksetzen. Vorher wird ein Sicherheitsstand von jetzt gesichert. Danach meldet der
 * Server alle ab und startet neu (Docker startet ihn wieder, Migrationen laufen beim Start).
 */
export async function ruecksicherungAusfuehren(o: { standId: string; von: string; log?: Log }) {
  return exklusiv('Rücksicherung', async () => {
    const log = o.log ?? still;
    const c = await cfgLesen();
    const k = await kopiaFuer(c);
    await k.verbinden(false);
    const stand = await standFinden(k, o.standId);
    const passt = pgPasst(await pgVersionen());
    if (passt) throw new BusinessError(passt);
    log('Sicherheitsstand von jetzt wird gesichert …');
    const sicher = await sicherungIntern({ art: 'vor-ruecksicherung', von: o.von, ausloeser: 'HAND', log });
    const sicherheit = new Date().toLocaleString('de-DE', { timeZone: 'Europe/Berlin' });
    const laeufe = await sql`select * from core.kopia_laeufe where ok is not null order by id desc limit 500`;
    const schemas = (await sql`select nspname from pg_namespace where nspname not like 'pg\\_%' and nspname not in ('information_schema', 'public')`).map((r) => r.nspname as string);
    wartung.an('Die Datenbank wird zurückgesichert.');
    try {
      log('Wartungsmodus an – Stand wird eingespielt …');
      // Kopia → pg_restore (erzeugt SQL) → psql in EINER Transaktion: scheitert etwas, bleibt alles wie vorher
      const zuSql = programm('pg_restore', ['--clean', '--if-exists', '--no-owner', '--file=-'], { stdin: true });
      const psql = programm('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '--single-transaction'], { stdin: true });
      const ein = psql.stdin as NodeJS.WritableStream;
      ein.write(vorspann(schemas));
      zuSql.stdout.pipe(ein, { end: false });
      zuSql.stdout.on('end', () => { ein.write(nachspann(c, { von: o.von, stand, sicherheit: `${sicherheit} (${mb(sicher.groesse)})`, laeufe: [...laeufe] })); ein.end(); });
      const rohr = new PassThrough();
      rohr.pipe(zuSql.stdin as NodeJS.WritableStream);
      const ab = new AbortController();
      await kette(ab, [zuSql, psql], [k.lesen(stand, rohr, ab.signal), zuSql.fertig, psql.fertig]);
    } catch (e) {
      wartung.aus();
      const t = `Rücksicherung gescheitert – die Datenbank ist unverändert (eine Transaktion). Ursache: ${(e as Error).message}`;
      await sql`insert into core.kopia_laeufe (art, ausloeser, von, beendet_am, ok, snapshot_id, meldung) values ('RUECKSICHERUNG', 'HAND', ${o.von}, now(), false, ${stand.id}, ${t})`.catch(() => undefined);
      throw new BusinessError(t);
    }
    log('Stand eingespielt – der Server startet neu.');
    neustart();
    return { text: `Zurückgesichert auf den Stand vom ${new Date(stand.start).toLocaleString('de-DE', { timeZone: 'Europe/Berlin' })}. Alle werden abgemeldet, das Portal startet neu.` };
  });
}

// ---------------------------------------------------------------- Arbeitsvorrat
export interface KopiaHinweis { titel: string; text: string; pfad: string }

/**
 * Hinweis für den Arbeitsvorrat – unabhängig vom Job-Zeitplan: zählt nur, wann zuletzt ein Stand gelang.
 * letzteSicherung/letzterFehler: jüngste erfolgreiche bzw. gescheiterte Sicherung; test: jüngster Rücksicherungstest.
 */
export function kopiaHinweis(b: {
  aktiv: boolean; letzteSicherung: string | null; letzterFehler: { zeit: string; meldung: string } | null; test: { ok: boolean; meldung: string } | null; jetzt?: number;
}): KopiaHinweis | null {
  if (!b.aktiv) return null;
  const jetzt = b.jetzt ?? Date.now();
  const pfad = '/admin/sicherung';
  if (b.letzterFehler && (!b.letzteSicherung || b.letzterFehler.zeit > b.letzteSicherung)) {
    return { titel: 'Sicherung (Kopia) fehlgeschlagen', text: b.letzterFehler.meldung, pfad };
  }
  if (!b.letzteSicherung || jetzt - new Date(b.letzteSicherung).getTime() > 36 * 3600_000) {
    const seit = b.letzteSicherung ? ` Letzter Stand: ${new Date(b.letzteSicherung).toLocaleString('de-DE', { timeZone: 'Europe/Berlin' })}.` : ' Bisher gibt es keinen Stand.';
    return { titel: 'Keine aktuelle Sicherung (Kopia)', text: `Seit über 36 Stunden wurde kein Stand gesichert – ist der Job „Sicherung (Kopia)“ eingeplant?${seit}`, pfad };
  }
  if (b.test && !b.test.ok) return { titel: 'Rücksicherungstest fehlgeschlagen', text: b.test.meldung, pfad };
  return null;
}

export async function kopiaHinweisLaden(): Promise<KopiaHinweis | null> {
  const [r] = await sql`
    select k.aktiv,
           (select max(beendet_am) from core.kopia_laeufe where art = 'SICHERUNG' and ok) as erfolg,
           (select row_to_json(x) from (select beendet_am as zeit, meldung from core.kopia_laeufe where art = 'SICHERUNG' and ok = false order by id desc limit 1) x) as fehler,
           (select row_to_json(x) from (select ok, meldung from core.kopia_laeufe where art in ('TEST', 'PRUEFUNG') and ok is not null order by id desc limit 1) x) as test
      from core.kopia_sicherung k where k.id = 1`;
  if (!r) return null;
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
  const f = r.fehler as { zeit: string; meldung: string } | null;
  return kopiaHinweis({
    aktiv: !!r.aktiv, letzteSicherung: iso(r.erfolg), letzterFehler: f ? { zeit: iso(f.zeit)!, meldung: f.meldung } : null,
    test: (r.test as { ok: boolean; meldung: string } | null) ?? null,
  });
}

/** Beim Serverstart: Läufe, die ein Neustart unterbrochen hat, als gescheitert vermerken (sonst stünden sie für immer auf „läuft“) */
export async function kopiaAbbruchBeimStart(): Promise<number> {
  const r = await sql`update core.kopia_laeufe set ok = false, beendet_am = now(), meldung = 'Durch einen Neustart des Portals abgebrochen.' where ok is null`;
  return r.count;
}
