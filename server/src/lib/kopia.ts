import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { BusinessError } from '../errors.js';
import { davBasis } from './webdav.js';

/**
 * Schlanke Anbindung an das Programm Kopia (https://kopia.io, im Portal-Image unter /usr/local/bin/kopia).
 *
 * Kopia zerlegt jede gesicherte Datei in Blöcke (inhaltsabhängige Schnitte, hier im Schnitt ~1 MB), benennt sie nach ihrer
 * Prüfsumme und lädt nur Blöcke hoch, die im Ziel noch fehlen – gepackt (zstd), verschlüsselt (AES-256) und zu Paketen von
 * ~20 MB gebündelt. Jeder Stand („Snapshot“) ist für sich vollständig; Aufräumen nach Aufbewahrung erledigt Kopia selbst.
 *
 * Zustand hält das Portal keinen: Die Verbindung (repository.config) liegt in einem Arbeitsordner unter /tmp und wird bei
 * Bedarf neu hergestellt – nach einem Update oder Neustart einfach beim nächsten Lauf. Ziel ist die Nextcloud (WebDAV);
 * für Tests auch ein Ordner im Dateisystem.
 */

export type KopiaZiel =
  | { art: 'webdav'; url: string; benutzer: string; passwort: string; ordner: string }
  | { art: 'dateisystem'; pfad: string };

/** Quelle, unter der die Datenbank-Stände abgelegt werden (Benutzer@Rechner:Pfad – frei gewählt, fest) */
export const QUELLE = 'tco@portal:/portal-datenbank';
export const DATEI = 'portal.dump';
/** Zerlegung in Blöcke – gilt für ein Repository ab dem Anlegen */
export const SPLITTER = 'DYNAMIC-1M-BUZHASH';
const HOST = 'portal';
const NUTZER = 'tco';

export interface Aufbewahrung { tage: number; wochen: number; monate: number }

export interface Stand {
  id: string; start: string; ende: string; groesse: number; beschreibung: string; tags: Record<string, string>; obj: string;
  /** behalten, weil: latest-1, daily-3, weekly-2 … (von Kopia vergeben) */
  gruende: string[];
}

export class KopiaFehler extends BusinessError {}

/** Zeichen, die im Zielordner nicht gehen: Kopia bekommt die Adresse unkodiert (siehe webdavUrl) */
export const ORDNER_VERBOTEN = /[%#?\\]/;

/**
 * WebDAV-Adresse des Zielordners in der Nextcloud – **unkodiert** (Leerzeichen, Klammern und @ bleiben, wie sie sind):
 * Kopia kodiert die Adresse selbst; eine vorab kodierte Adresse (…%40…) würde doppelt kodiert und der Ordner nicht gefunden
 * (gemessen: „PROPFIND /: 404“ beim Anlegen). %, # und ? sind deshalb im Ordnernamen nicht erlaubt.
 */
export function webdavUrl(url: string, benutzer: string, ordner: string): string {
  if (ORDNER_VERBOTEN.test(ordner)) throw new BusinessError('Der Zielordner darf die Zeichen % # ? \\ nicht enthalten.');
  const seg = ordner.split('/').map((s) => s.trim()).filter(Boolean);
  return [decodeURIComponent(davBasis(url, benutzer)), ...seg].join('/');
}

/** Fehlermeldung von Kopia in Worten (die letzte aussagekräftige Zeile, Kennwörter entfernt) */
export function kopiaMeldung(stderr: string, geheim: string[] = []): string {
  let t = stderr.split('\n').map((z) => z.trim()).filter((z) => z && !/^(Snapshotting|Connected to|NOTICE|Listed \d+ blobs|Cleaned up|GC |Running (full|quick) maintenance|Finished (full|quick) maintenance|Looking for |Setting policy|- setting )/.test(z));
  // Kennwörter zuerst entfernen – nur aus dem Text von Kopia, nicht aus den eigenen Meldungen
  t = t.map((z) => geheim.reduce((x, g) => (g ? x.split(g).join('***') : x), z.replace(/^ERROR\s+/, '')));
  const m = t.find((z) => /invalid repository password/i.test(z)) ? 'Das Sicherungs-Passwort passt nicht zu den vorhandenen Sicherungen im Zielordner.'
    : t.find((z) => /401|unauthori[sz]ed/i.test(z)) ? 'Die Nextcloud lehnt die Anmeldung ab (Benutzer oder App-Passwort falsch).'
      : t.find((z) => /no such host|connection refused|timeout|deadline exceeded/i.test(z)) ? `Nextcloud nicht erreichbar: ${t.find((z) => /no such host|connection refused|timeout|deadline exceeded/i.test(z))}`
        : t.at(-1) ?? 'Kopia meldet einen Fehler ohne Text.';
  return m.length > 500 ? `${m.slice(0, 500)} …` : m;
}

const BIN = () => process.env.KOPIA_BIN ?? 'kopia';

/**
 * Kopia räumt nach schreibenden Befehlen (policy set, snapshot create/delete) von selbst auf, sobald es fällig ist – über WebDAV
 * dauert das leicht länger als eine Minute. In der Nacht zum 25.12.2026 lief es in das Zeitlimit von „policy set“ (60 s): Der Lauf
 * scheiterte, bevor etwas gesichert war. Deshalb räumt nur noch wartung() auf, nach dem Sichern und mit eigenem Zeitlimit.
 */
const OHNE_AUFRAEUMEN = '--no-auto-maintenance';

export class Kopia {
  readonly ordner: string;
  constructor(private readonly ziel: KopiaZiel, private readonly passwort: string, arbeitsordner?: string) {
    // je Ziel und Passwort ein eigener Arbeitsordner – ein geändertes Ziel verbindet sich neu
    const kennung = crypto.createHash('sha256').update(JSON.stringify(ziel)).update(passwort).digest('hex').slice(0, 16);
    this.ordner = arbeitsordner ?? path.join(os.tmpdir(), 'portal-kopia', kennung);
  }

  private env(): NodeJS.ProcessEnv {
    return {
      PATH: process.env.PATH, HOME: this.ordner, TZ: process.env.TZ ?? 'Europe/Berlin',
      KOPIA_PASSWORD: this.passwort,
      KOPIA_CONFIG_PATH: path.join(this.ordner, 'repository.config'),
      KOPIA_CACHE_DIRECTORY: path.join(this.ordner, 'cache'),
      KOPIA_LOG_DIR: path.join(this.ordner, 'logs'),
      KOPIA_CHECK_FOR_UPDATES: 'false',
      KOPIA_PERSIST_CREDENTIALS_ON_CONNECT: 'true',
      // Netz-Einstellungen des Servers gelten auch für Kopia (Proxy, eigene Zertifikate)
      ...Object.fromEntries(['HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'no_proxy', 'SSL_CERT_FILE', 'SSL_CERT_DIR']
        .filter((k) => process.env[k]).map((k) => [k, process.env[k]])),
      ...(this.ziel.art === 'webdav' ? { KOPIA_WEBDAV_PASSWORD: this.ziel.passwort } : {}),
    };
  }

  private geheim(): string[] { return [this.passwort, this.ziel.art === 'webdav' ? this.ziel.passwort : ''].filter(Boolean); }

  /** Kopia aufrufen; stdin optional als Strom, stdout optional in einen Strom (sonst als Text zurück) */
  async lauf(args: string[], o: { stdin?: Readable; stdout?: Writable; timeoutMs?: number; signal?: AbortSignal } = {}): Promise<{ out: string; err: string; kind: ChildProcess }> {
    await fs.mkdir(this.ordner, { recursive: true, mode: 0o700 });
    const kind = spawn(BIN(), args, { env: this.env(), cwd: this.ordner, stdio: [o.stdin ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    if (o.stdout) kind.stdout!.pipe(o.stdout); else kind.stdout!.on('data', (d) => { out += d; });
    kind.stderr!.on('data', (d) => { err = (err + d).slice(-20_000); });
    if (o.stdin) {
      o.stdin.pipe(kind.stdin!);
      kind.stdin!.on('error', () => undefined); // Kopia beendet → Schreibfehler am Rohr ist Folge, nicht Ursache
    }
    // beenden und die Ausgabe leerlaufen lassen: hängt sie an einem Rohr, das niemand mehr liest, käme sonst nie „close“
    // reagiert Kopia nicht (z. B. weil es auf Daten wartet), nach fünf Sekunden hart beenden – sonst hinge der Lauf für immer
    let hart: NodeJS.Timeout | null = null;
    const abbruch = () => { kind.kill('SIGTERM'); kind.stdout!.unpipe(); kind.stdout!.resume(); hart ??= setTimeout(() => kind.kill('SIGKILL'), 5_000); };
    let abgelaufen = false;
    const zeit = o.timeoutMs ? setTimeout(() => { abgelaufen = true; abbruch(); }, o.timeoutMs) : null;
    o.signal?.addEventListener('abort', abbruch);
    try {
      const code = await new Promise<number | null>((ok, fehler) => {
        kind.on('error', (e) => fehler((e as NodeJS.ErrnoException).code === 'ENOENT'
          ? new KopiaFehler('Das Programm Kopia ist auf dem Server nicht installiert (erst ab dem Portal-Image mit Kopia vorhanden).')
          : e));
        kind.on('close', ok);
      });
      if (abgelaufen) throw new KopiaFehler(`Zeitlimit überschritten: Kopia war nach ${Math.round(o.timeoutMs! / 1000)} s mit „${args.filter((a) => !a.startsWith('-')).slice(0, 2).join(' ')}“ nicht fertig und wurde abgebrochen.`);
      if (code !== 0) throw new KopiaFehler(kopiaMeldung(err, this.geheim()));
      return { out, err, kind };
    } finally {
      if (zeit) clearTimeout(zeit);
      if (hart) clearTimeout(hart);
      o.signal?.removeEventListener('abort', abbruch);
    }
  }

  private speicherArgs(): string[] {
    if (this.ziel.art === 'dateisystem') return ['filesystem', `--path=${this.ziel.pfad}`];
    return ['webdav', `--url=${webdavUrl(this.ziel.url, this.ziel.benutzer, this.ziel.ordner)}`, `--webdav-username=${this.ziel.benutzer}`];
  }

  /**
   * Mit dem Repository verbinden; gibt es im Ziel noch keins, wird es angelegt (`anlegen`). Ein vorhandenes Repository mit
   * anderem Passwort wird nie überschrieben – Kopia lehnt das Anlegen über vorhandenen Daten ab.
   */
  async verbinden(anlegen = true): Promise<{ neu: boolean; id: string }> {
    const cfg = path.join(this.ordner, 'repository.config');
    let neu = false;
    const frisch = !(await fs.access(cfg).then(() => true, () => false));
    if (frisch) {
      const gemeinsam = [`--override-hostname=${HOST}`, `--override-username=${NUTZER}`];
      try {
        await this.lauf(['repository', 'connect', ...this.speicherArgs(), ...gemeinsam], { timeoutMs: 120_000 });
      } catch (e) {
        if (!anlegen || !/not initialized|repository not found|kopia\.repository.*(not found|404)|BLOB not found/i.test((e as Error).message)) throw e;
        // kleine Blöcke (im Schnitt 1 MB statt 4 MB): gemessen an einem 290-MB-Abzug überträgt ein Folgetag damit 0,8–2 MB statt 4–7 MB
        await this.lauf(['repository', 'create', ...this.speicherArgs(), ...gemeinsam, '--description=Portal-Sicherung', `--object-splitter=${SPLITTER}`], { timeoutMs: 180_000 });
        neu = true;
      }
    }
    // Zwischenspeicher klein halten (Vorgabe wären 5 GB) – er liegt im Container und wird bei Bedarf neu gefüllt
    if (frisch) await this.lauf(['cache', 'set', '--content-cache-size-mb=200', '--metadata-cache-size-mb=200'], { timeoutMs: 60_000 });
    const { out } = await this.lauf(['repository', 'status', '--json'], { timeoutMs: 60_000 });
    const s = JSON.parse(out) as { uniqueIDHex?: string };
    return { neu, id: s.uniqueIDHex ?? '' };
  }

  /** Verbindung vergessen (z. B. nach geändertem Passwort oder Ziel) */
  async trennen(): Promise<void> {
    await fs.rm(this.ordner, { recursive: true, force: true });
  }

  /** Aufbewahrung und Kompression festlegen (idempotent, bei jedem Lauf) */
  async richtlinie(a: Aufbewahrung): Promise<void> {
    await this.lauf(['policy', 'set', '--global', '--keep-latest=3', '--keep-hourly=0', `--keep-daily=${a.tage}`, `--keep-weekly=${a.wochen}`,
      `--keep-monthly=${a.monate}`, '--keep-annual=0', '--compression=zstd', OHNE_AUFRAEUMEN], { timeoutMs: 60_000 });
  }

  /** Strom als Stand sichern (Datei DATEI in QUELLE); Rückgabe: Kennung und Größe des Stands */
  async sichern(quelle: Readable, o: { beschreibung: string; tags: Record<string, string>; signal?: AbortSignal }): Promise<{ id: string; groesse: number }> {
    const tags = Object.entries(o.tags).map(([k, v]) => `--tags=${k}:${v}`);
    const { out } = await this.lauf(['snapshot', 'create', `--stdin-file=${DATEI}`, `--override-source=${QUELLE}`, `--description=${o.beschreibung}`, ...tags, OHNE_AUFRAEUMEN, '--json', '-'],
      { stdin: quelle, signal: o.signal, timeoutMs: 4 * 3600_000 });
    const s = JSON.parse(out) as { id: string; rootEntry: { summ?: { size?: number } } };
    return { id: s.id, groesse: s.rootEntry.summ?.size ?? 0 };
  }

  /** Stand löschen (z. B. wenn der Abzug unvollständig war) */
  async loeschen(id: string): Promise<void> {
    await this.lauf(['snapshot', 'delete', id, '--delete', OHNE_AUFRAEUMEN], { timeoutMs: 120_000 });
  }

  /** alle Stände der Datenbank, jüngster zuerst */
  async staende(): Promise<Stand[]> {
    const { out } = await this.lauf(['snapshot', 'list', QUELLE, '--json'], { timeoutMs: 120_000 });
    const l = JSON.parse(out || '[]') as {
      id: string; description?: string; startTime: string; endTime: string; tags?: Record<string, string>; retentionReason?: string[];
      rootEntry: { obj: string; summ?: { size?: number } };
    }[];
    return l.map((s) => ({
      id: s.id, start: s.startTime, ende: s.endTime, groesse: s.rootEntry.summ?.size ?? 0, beschreibung: s.description ?? '', obj: s.rootEntry.obj,
      tags: Object.fromEntries(Object.entries(s.tags ?? {}).map(([k, v]) => [k.replace(/^tag:/, ''), v])), gruende: s.retentionReason ?? [],
    })).sort((a, b) => b.start.localeCompare(a.start));
  }

  /** Inhalt eines Stands (den Datenbankabzug) in einen Strom schreiben */
  async lesen(stand: Pick<Stand, 'obj'>, ziel: Writable, signal?: AbortSignal): Promise<void> {
    await this.lauf(['show', `${stand.obj}/${DATEI}`], { stdout: ziel, signal, timeoutMs: 4 * 3600_000 });
  }

  /** Stichprobe: Prozent der Dateien vollständig zurückladen und prüfen (Metadaten immer vollständig) */
  async pruefen(prozent: number): Promise<{ fehler: number; gelesen: number }> {
    const { out } = await this.lauf(['snapshot', 'verify', `--verify-files-percent=${prozent}`, '--json'], { timeoutMs: 4 * 3600_000 });
    const zeilen = out.trim().split('\n').filter(Boolean);
    const j = JSON.parse(zeilen.at(-1) ?? '{}') as { errorCount?: number; stats?: { readBytes?: number } };
    return { fehler: j.errorCount ?? 0, gelesen: j.stats?.readBytes ?? 0 };
  }

  /** belegter Platz im Ziel (Summe aller Pakete) */
  async belegt(): Promise<number> {
    const { out } = await this.lauf(['blob', 'list', '--json'], { timeoutMs: 600_000 });
    return (JSON.parse(out || '[]') as { length: number }[]).reduce((s, b) => s + (b.length ?? 0), 0);
  }

  /** Wartung: nicht mehr benötigte Blöcke löschen (voll = gründlich, sonst schnell) */
  async wartung(voll: boolean): Promise<void> {
    await this.lauf(['maintenance', 'run', voll ? '--full' : '--no-full'], { timeoutMs: 4 * 3600_000 });
  }
}
