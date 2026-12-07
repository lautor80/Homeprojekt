import { nextcloudZugang } from './lib/nextcloud.js';
import { sql, type Tx } from './db.js';
import { BusinessError } from './errors.js';
import { bereichsUebersicht, dateiAsync, dateiname, fehlendeTabellen, schaetzung, sichern, sollTabellen, speichern, type Dateiformat } from './backup.js';
import { laufend, starten, type Job, type Phase } from './backup-job.js';
import { dateienUebertragen, uebertragungPruefen } from './backup-dateien.js';
import { WebDav, WebDavFehler } from './lib/webdav.js';

/**
 * Täglicher Export einer vollständigen Portal-Sicherung in einen festen Nextcloud-Ordner (WebDAV).
 * Läuft einmal am Tag ab der eingestellten Uhrzeit (Zeitzone des Servers, Europe/Berlin), löscht
 * danach automatische Sicherungen im Zielordner, die älter als die Aufbewahrungsdauer sind. Die minütliche Prüfung ist der
 * Job „core.backup.nextcloud“ (Administration → System → Jobs, server/src/jobs-kern.ts) – dort auch „Jetzt ausführen“.
 * Formate: eine Datei (.portal bzw. ZIP mit XML) oder – ohne ZIP – dateiweise: je Lauf ein Ordner mit einzelnen
 * XML-Dateien (siehe backup-dateien.ts). In jedem Fall wird nach dem Upload geprüft, ob alles vollständig angekommen ist.
 * Ergebnis und Fehler stehen in core.backup_export (Anzeige in Administration → System → Sicherung und im Arbeitsvorrat).
 */

/** Status während eines Laufs (core.backup_export.letzte_meldung) */
export const LAEUFT = 'läuft …';

/** eine Datei (.portal, ZIP mit XML) oder „dateien“ = dateiweise Übertragung einzelner XML-Dateien ohne ZIP */
export type ExportFormat = Dateiformat | 'dateien';
export interface ExportCfg {
  aktiv: boolean; url: string; benutzer: string; passwort: string; ordner: string; uhrzeit: string; format: ExportFormat;
  datei_passwort: string; mit_aenderungsbelegen: boolean; aufbewahrung_tage: number;
}
export interface ExportStatus { letzter_lauf: string | null; letzter_erfolg: string | null; letzte_meldung: string | null; letzte_datei: string | null; letzte_dauer_s: number | null; letzter_fehler: boolean }

export async function cfgLesen(db: Tx = sql as unknown as Tx): Promise<ExportCfg & ExportStatus> {
  const [c] = await db`select aktiv, url, benutzer, passwort, ordner, uhrzeit, format, datei_passwort, mit_aenderungsbelegen, aufbewahrung_tage,
                              letzter_lauf, letzter_erfolg, letzte_meldung, letzte_datei, letzte_dauer_s, letzter_fehler
                         from core.backup_export where id = 1`;
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
  // Adresse, Benutzer und App-Passwort kommen aus der einen Anbindung „nextcloud“ (#232, S2) – die Spalten hier werden nicht mehr gelesen
  const z = await nextcloudZugang(db);
  return { ...(c as unknown as ExportCfg & ExportStatus), ...z, letzter_lauf: iso(c?.letzter_lauf), letzter_erfolg: iso(c?.letzter_erfolg) };
}

export function cfgPruefen(c: ExportCfg): string[] {
  const f: string[] = [];
  if (!/^https?:\/\/\S+$/i.test(c.url.trim())) f.push('Nextcloud-Adresse (https://…)');
  if (!c.benutzer.trim()) f.push('Benutzer');
  if (!c.passwort) f.push('App-Passwort');
  if (!c.ordner.trim() || c.ordner.includes('..')) f.push('Zielordner');
  if (!['portal', 'zip', 'dateien'].includes(c.format)) f.push('Format');
  if (c.format === 'portal' && c.datei_passwort && c.datei_passwort.length < 8) f.push('Datei-Passwort (mindestens 8 Zeichen)');
  return f;
}

const dav = (c: ExportCfg) => new WebDav(c.url, c.benutzer.trim(), c.passwort);
/** automatisch erzeugte Sicherungen im Zielordner (nur diese werden aufgeräumt) */
export const AUTO = /^portal_\d{4}-\d{2}-\d{2}_\d{6}_automatisch(?:_\d+)?\.(portal|zip)$/;
/** automatisch erzeugte Ordner der dateiweisen Übertragung; Zeitpunkt steht im Namen (Serverzeit) */
export const AUTO_ORDNER = /^portal_(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})(\d{2})_automatisch(?:_\d+)?$/;
const ordnerZeit = (name: string): number | null => {
  const m = AUTO_ORDNER.exec(name);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : null;
};

/** Verbindung prüfen: Ordner anlegen (falls nötig) und auflisten */
export async function verbindungTesten(c: ExportCfg) {
  const fehlt = cfgPruefen(c);
  if (fehlt.length) throw new BusinessError(`Bitte ergänzen: ${fehlt.join(', ')}.`);
  const d = dav(c);
  try {
    await d.ordnerAnlegen(c.ordner);
    const l = await d.liste(c.ordner);
    const auto = l.filter((e) => (e.ordner ? AUTO_ORDNER : AUTO).test(e.name));
    return { text: `Verbunden. Zielordner ${c.ordner} ist erreichbar (${l.length} Einträge, davon ${auto.length} automatische Sicherung(en)).` };
  } catch (e) {
    if (e instanceof WebDavFehler) throw new BusinessError(e.message);
    throw e;
  }
}

async function statusSetzen(s: Partial<ExportStatus>) {
  await sql`update core.backup_export set letzter_lauf = coalesce(${s.letzter_lauf ?? null}::timestamptz, letzter_lauf),
                                         letzter_erfolg = coalesce(${s.letzter_erfolg ?? null}::timestamptz, letzter_erfolg),
                                         letzte_meldung = ${s.letzte_meldung ?? null}, letzte_datei = coalesce(${s.letzte_datei ?? null}, letzte_datei),
                                         letzte_dauer_s = ${s.letzte_dauer_s ?? null}, letzter_fehler = ${s.letzter_fehler ?? false}
             where id = 1`;
}

/** Sicherung erzeugen, hochladen, alte automatische Sicherungen im Zielordner löschen */
export async function exportAusfuehren(c: ExportCfg, von: string, setze: (p: Phase, teil?: number, detail?: string) => void) {
  const fehlt = cfgPruefen(c);
  if (fehlt.length) throw new BusinessError(`Nextcloud-Export unvollständig eingerichtet: ${fehlt.join(', ')}.`);
  const start = Date.now();
  await statusSetzen({ letzter_lauf: new Date().toISOString(), letzte_meldung: LAEUFT });
  try {
    const gesamt = Math.max(1, await schaetzung({ mitAenderungsbelegen: c.mit_aenderungsbelegen }));
    setze('lesen', 0);
    const inhalt = await sichern({
      mitAenderungsbelegen: c.mit_aenderungsbelegen, von, art: 'automatisch', notiz: `Nextcloud-Export nach ${c.ordner}`,
      fortschritt: (f) => setze('lesen', Math.min(0.99, f.zeilen / gesamt), `Tabelle ${f.nr} von ${f.anzahl}: ${f.tabelle}`),
    });
    // Vollständigkeit: jede Tabelle jedes aktiven Bereichs (Basis, TC Oberthal, Transport/Euroflex …) muss enthalten sein
    const fehlen = fehlendeTabellen(inhalt.manifest, await sollTabellen(c.mit_aenderungsbelegen));
    if (fehlen.length) throw new BusinessError(`Sicherung unvollständig – es fehlen ${fehlen.length}: ${fehlen.slice(0, 8).join(', ')}${fehlen.length > 8 ? ' …' : ''}`);
    const bereiche = bereichsUebersicht(inhalt.manifest);
    const d = dav(c);
    const zeilen = inhalt.manifest.tabellen.reduce((s, t) => s + t.zeilen, 0);
    const pw = c.format === 'portal' ? c.datei_passwort || null : null;
    let name: string;
    let groesse: number;
    let was: string;
    if (c.format === 'dateien') {
      // dateiweise, ohne ZIP: je Tabelle eine XML-Datei in einem eigenen Ordner, Manifest zuletzt, danach Prüfung
      const u = await dateienUebertragen(d, c.ordner, dateiname(inhalt.manifest, 'zip').replace(/\.zip$/, ''), inhalt, {
        hochladen: (teil, detail) => setze('dateien', teil, detail),
        pruefen: (teil, detail) => setze('pruefen', teil, detail),
      });
      name = u.ordner;
      groesse = u.bytes;
      was = `Ordner ${name} nach ${c.ordner} übertragen (${u.dateien} Dateien einzeln, ${(groesse / 1024 / 1024).toFixed(1)} MB, ${zeilen.toLocaleString('de-DE')} Datensätze, Vollständigkeit geprüft`;
    } else {
      setze('packen', 0.1, c.format === 'zip' ? 'ZIP mit XML' : pw ? 'komprimiert und verschlüsselt' : 'komprimiert');
      const b = await dateiAsync(inhalt, c.format, pw);
      name = dateiname(inhalt.manifest, c.format);
      groesse = b.length;
      setze('hochladen', 0.1, `${name} (${(groesse / 1024 / 1024).toFixed(1)} MB)`);
      await d.ordnerAnlegen(c.ordner);
      await d.hochladen(`${c.ordner}/${name}`, b);
      setze('pruefen', 0.2, name);
      await uebertragungPruefen(d, c.ordner, new Map([[name, groesse]]));
      was = `${name} nach ${c.ordner} hochgeladen (${(groesse / 1024 / 1024).toFixed(1)} MB, ${zeilen.toLocaleString('de-DE')} Datensätze${pw ? ', verschlüsselt' : ''}, Größe geprüft`;
    }
    setze('aufraeumen', 0.2);
    let geloescht = 0;
    if (c.aufbewahrung_tage > 0) {
      const grenze = Date.now() - c.aufbewahrung_tage * 86_400_000;
      for (const e of await d.liste(c.ordner)) {
        if (e.name === name) continue;
        if (e.ordner) {
          // Ordner der dateiweisen Übertragung: Alter aus dem Namen (das Änderungsdatum eines Ordners ist nicht verlässlich)
          const z = ordnerZeit(e.name);
          if (z === null || z >= grenze) continue;
        } else if (!AUTO.test(e.name) || !e.geaendert || new Date(e.geaendert).getTime() >= grenze) continue;
        await d.loeschen(`${c.ordner}/${e.name}`, e.ordner);
        geloescht++;
      }
    }
    const dauer = Math.round((Date.now() - start) / 1000);
    const text = `${was}, ${dauer} s). Enthalten: ${bereiche}` + (geloescht ? `; ${geloescht} ältere Sicherung(en) gelöscht.` : '.');
    await statusSetzen({ letzter_erfolg: new Date().toISOString(), letzte_meldung: text, letzte_datei: name, letzte_dauer_s: dauer, letzter_fehler: false });
    return { name, groesse, geloescht, text };
  } catch (e) {
    const text = e instanceof WebDavFehler || e instanceof BusinessError ? e.message : `Unerwarteter Fehler: ${(e as Error).message}`;
    await statusSetzen({ letzte_meldung: text, letzte_dauer_s: Math.round((Date.now() - start) / 1000), letzter_fehler: true }).catch(() => undefined);
    throw new BusinessError(text);
  }
}

/** Export als Hintergrundauftrag (mit Fortschritt) */
export const exportStarten = (c: ExportCfg, von: string): Job => starten('nextcloud', von, (setze) => exportAusfuehren(c, von, setze));

/** Manuelle Sicherung als Hintergrundauftrag (mit Fortschritt), Ablage im Sicherungsordner */
export function sicherungStarten(o: { schemas: string[]; mitAenderungsbelegen: boolean; notiz: string; format: Dateiformat; passwort: string | null }, von: string): Job {
  return starten('sicherung', von, async (setze) => {
    const gesamt = Math.max(1, await schaetzung(o));
    setze('lesen', 0);
    const inhalt = await sichern({
      schemas: o.schemas, mitAenderungsbelegen: o.mitAenderungsbelegen, von, notiz: o.notiz,
      fortschritt: (f) => setze('lesen', Math.min(0.99, f.zeilen / gesamt), `Tabelle ${f.nr} von ${f.anzahl}: ${f.tabelle}`),
    });
    setze('packen', 0.1, o.format === 'zip' ? 'ZIP mit XML' : o.passwort ? 'komprimiert und verschlüsselt' : 'komprimiert');
    const b = await dateiAsync(inhalt, o.format, o.passwort);
    setze('speichern', 0.5);
    const r = await speichern(inhalt, o.passwort, o.format, b);
    const zeilen = inhalt.manifest.tabellen.reduce((s, t) => s + t.zeilen, 0);
    return {
      ...r,
      text: `Sicherung erstellt: ${inhalt.manifest.schemas.length} Bereich(e), ${inhalt.manifest.tabellen.length} Tabellen, ${zeilen.toLocaleString('de-DE')} Datensätze${o.passwort ? ', verschlüsselt' : ''}${o.format === 'zip' ? ', als ZIP mit XML' : ''}.`
        + (r.dauerhaft ? '' : ' Achtung: Der Sicherungsordner ist nicht dauerhaft – bitte die Datei herunterladen.'),
    };
  });
}

// ---------------------------------------------------------------- Zeitplan
const lokal = (d: Date) => ({ datum: d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }), zeit: d.toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }) });

/**
 * Wiederholung nach einem Fehlschlag: ist der heutige Lauf gescheitert (z. B. Nextcloud gerade nicht erreichbar), wird er
 * am selben Tag zu diesen Zeiten nach der eingestellten Uhrzeit erneut versucht – je Zeitpunkt höchstens ein Versuch.
 */
export const WIEDERHOLUNG_MIN = [30, 90, 180];
const minuten = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** nächster Wiederholungsversuch heute (HH:MM) nach einem gescheiterten Lauf – null, wenn keiner mehr ansteht */
export function naechsterVersuch(c: ExportCfg & ExportStatus, jetzt = new Date()): string | null {
  if (!c.aktiv || !c.letzter_fehler || !c.letzter_lauf || cfgPruefen(c).length) return null;
  const h = lokal(jetzt);
  const l = lokal(new Date(c.letzter_lauf));
  // nur der heutige Lauf; heute schon erfolgreich exportiert → nichts zu wiederholen
  if (l.datum !== h.datum || (c.letzter_erfolg && lokal(new Date(c.letzter_erfolg)).datum === h.datum)) return null;
  const nach = minuten(l.zeit);
  const slot = WIEDERHOLUNG_MIN.map((m) => minuten(c.uhrzeit) + m).find((m) => m > nach && m < 24 * 60);
  return slot === undefined ? null : `${String(Math.floor(slot / 60)).padStart(2, '0')}:${String(slot % 60).padStart(2, '0')}`;
}

/** fällig: aktiv, Uhrzeit erreicht und heute noch nicht gelaufen – oder der heutige Lauf scheiterte und ein Wiederholungszeitpunkt ist erreicht */
export function faellig(c: ExportCfg & ExportStatus, jetzt = new Date()): boolean {
  if (!c.aktiv || cfgPruefen(c).length) return false;
  const h = lokal(jetzt);
  if (h.zeit < c.uhrzeit) return false;
  if (!c.letzter_lauf || lokal(new Date(c.letzter_lauf)).datum !== h.datum) return true;
  const w = naechsterVersuch(c, jetzt);
  return !!w && h.zeit >= w;
}

/** Startzeit dieses Server-Prozesses: ein „läuft …“ von davor kann nur ein abgebrochener Lauf sein */
const PROZESS_START = Date.now();
/** so lange darf ein Export höchstens laufen, bevor er als abgebrochen gilt (auch bei mehreren Instanzen) */
const HOECHSTDAUER_MS = 3 * 3600_000;

/**
 * Abgebrochener Lauf: Status steht noch auf „läuft …“, in diesem Prozess läuft aber nichts – der Server wurde währenddessen
 * neu gestartet (z. B. automatisches Update) oder der Lauf dauert unmöglich lange. Ohne diese Erkennung bliebe der Status für
 * immer auf „läuft …“: kein Fehler im Arbeitsvorrat und keine Wiederholung.
 */
export function abgebrochen(c: ExportStatus, laeuftHier: boolean, prozessStart = PROZESS_START, jetzt = Date.now()): boolean {
  if (laeuftHier || c.letzte_meldung !== LAEUFT || !c.letzter_lauf) return false;
  const start = new Date(c.letzter_lauf).getTime();
  return start < prozessStart || jetzt - start > HOECHSTDAUER_MS;
}

/** nach einem Abbruch sofort neu versuchen, wenn die letzte erfolgreiche Sicherung älter als ein Tag ist */
export function sofortNachAbbruch(c: ExportStatus, jetzt = Date.now()): boolean {
  return !c.letzter_erfolg || jetzt - new Date(c.letzter_erfolg).getTime() > 24 * 3600_000;
}

/** Kennung des Jobs, der den täglichen Export auslöst (server/src/jobs-kern.ts) */
export const EXPORT_JOB = 'core.backup.nextcloud';
const ABBRUCH_TEXT = 'Abgebrochen: Der Server wurde während des Exports neu gestartet (z. B. Update).';

/**
 * Beim Start des Servers: Steht der Status noch auf „läuft …“, kann das nur ein abgebrochener Lauf sein. Ist der Job eingeplant,
 * erkennt er das selbst und wiederholt den Export (`exportNachPlan`). Ist er **nicht** eingeplant – der Export wurde von Hand
 * gestartet –, bliebe der Status für immer auf „läuft …“ stehen (so geschehen im Dezember 2026: drei Tage lang, der
 * Arbeitsvorrat zeigte nur „läuft …“). Dann wird der Lauf hier als abgebrochen vermerkt.
 */
export async function abbruchBeimStart(): Promise<boolean> {
  const r = await sql`update core.backup_export set letzte_meldung = ${ABBRUCH_TEXT}, letzter_fehler = true
                       where id = 1 and letzte_meldung = ${LAEUFT}
                         and not exists (select 1 from core.jobs j where j.id = ${EXPORT_JOB} and j.eingeplant)
                      returning id`;
  return r.length > 0;
}

export interface ExportHinweis { titel: string; text: string; pfad: string }

/**
 * Eintrag im Arbeitsvorrat zum Nextcloud-Export – null, wenn alles in Ordnung ist. Reihenfolge nach Ursache:
 * Job nicht eingeplant (dann kommt gar keine tägliche Sicherung, was vorher nur als „Keine aktuelle Sicherung“ bzw.
 * mit dem Text „läuft …“ erschien) – Lauf gescheitert – seit über 36 Stunden keine erfolgreiche Sicherung.
 * `erfolg`: Datum der letzten erfolgreichen Sicherung (TT.MM.JJJJ) oder null.
 */
export function exportHinweis(b: { aktiv: boolean; letzter_fehler: boolean; veraltet: boolean; letzte_meldung: string | null; jobEingeplant: boolean; erfolg: string | null }): ExportHinweis | null {
  if (!b.aktiv) return null;
  const zuletzt = b.erfolg ? ` Letzte erfolgreiche Sicherung: ${b.erfolg}.` : ' Bisher gibt es keine erfolgreiche Sicherung.';
  if (!b.jobEingeplant) {
    return {
      titel: 'Täglicher Nextcloud-Export ist nicht eingeplant',
      text: `Der Export ist eingerichtet, der Job „Nextcloud-Export der Sicherung“ ist aber nicht eingeplant – es läuft keine tägliche Sicherung. Unter Administration → System → Jobs einplanen.${zuletzt}`,
      pfad: '/admin/jobs',
    };
  }
  if (b.letzter_fehler) return { titel: 'Nextcloud-Export der Sicherung fehlgeschlagen', text: b.letzte_meldung ?? 'Der Export ist gescheitert.', pfad: '/admin/sicherung' };
  if (!b.veraltet) return null;
  const text = b.letzte_meldung === LAEUFT ? `Der letzte Lauf ist noch nicht beendet.${zuletzt}` : b.letzte_meldung ?? 'Der tägliche Export ist noch nicht gelaufen.';
  return { titel: 'Keine aktuelle Sicherung in der Nextcloud', text, pfad: '/admin/sicherung' };
}

/** nächtliche Datenbank-Sicherung (Container „backup“): jüngste Datei älter als 36 Stunden? Ohne Dateien kein Hinweis (Dienst nicht eingerichtet). */
export function dumpVeraltet(juengste: string | null | undefined, jetzt = Date.now()): boolean {
  if (!juengste) return false;
  const t = new Date(juengste).getTime();
  return Number.isFinite(t) && jetzt - t > 36 * 3600_000;
}

/**
 * Prüfung nach Plan (Job „core.backup.nextcloud“, jede Minute – server/src/jobs-kern.ts): abgebrochenen Lauf erkennen,
 * Fälligkeit prüfen und den Lauf atomar beanspruchen (mehrere Instanzen: nur wer den gelesenen Stand noch vorfindet,
 * exportiert). Rückgabe: die Einrichtung, mit der jetzt exportiert wird – null, wenn nichts zu tun ist.
 */
export async function exportNachPlan(log: (text: string, stufe?: 'info' | 'warnung') => void): Promise<(ExportCfg & ExportStatus) | null> {
  let c = await cfgLesen();
  let sofort = false;
  if (c.aktiv && abgebrochen(c, !!laufend())) {
    await statusSetzen({ letzte_meldung: `${ABBRUCH_TEXT.slice(0, -1)} – der Export wird wiederholt.`, letzter_fehler: true });
    log('Abgebrochenen Lauf erkannt (Server während des Exports neu gestartet).', 'warnung');
    c = await cfgLesen();
    sofort = sofortNachAbbruch(c) && !cfgPruefen(c).length;
  }
  // läuft gerade eine Sicherung (von Hand oder Export), beim nächsten Durchlauf erneut prüfen
  if (!(sofort || faellig(c)) || laufend()) return null;
  const [frei] = await sql`update core.backup_export set letzter_lauf = now()
                            where id = 1 and date_trunc('milliseconds', letzter_lauf) is not distinct from ${c.letzter_lauf}::timestamptz
                            returning id`;
  if (!frei) return null;
  const wiederholung = !!c.letzter_lauf && lokal(new Date(c.letzter_lauf)).datum === lokal(new Date()).datum;
  log(sofort ? 'Neuer Versuch nach Abbruch.' : wiederholung ? 'Täglicher Export: neuer Versuch nach Fehlschlag.' : 'Täglicher Export ist fällig.');
  return c;
}
