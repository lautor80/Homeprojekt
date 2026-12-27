/**
 * Dateiablage Stufe 1 (Issue 639): Anlagen der Vorstands-App liegen in Paperless, das Portal speichert nur die Verknüpfung.
 *
 * Gilt für tco.vs_anlagen (Sitzung, Tagesordnungspunkt), tco.vs_themen_anlagen (Thema, Aufgabe/Schritt) und
 * tco.cl_anlagen (Checkliste, Checklistenpunkt – Issue 713). Ebenso tco.lsvs_anlagen (Bestätigung des LSVS am Lauf der
 * Bestandsmeldung) – mit eigenem Ablagekontext „lsvs.bestaetigung“ statt „vorstand.anlage“.
 *  - Hochladen bleibt schnell: die Datei wird wie bisher im Portal gesichert (inhalt) und gleich danach im Hintergrund
 *    nach Paperless gegeben (ablageAnstossen). Mit der Dokumentnummer wird inhalt geleert.
 *  - Ist Paperless nicht erreichbar oder verarbeitet es noch, bleibt die Datei vorübergehend im Portal; der Job
 *    „tco.vorstand.anlagen_ablage“ versucht es erneut (Abstand wächst: 5, 10, 20 … Minuten, höchstens 24 Stunden). Derselbe
 *    Job zieht bestehende Anlagen um. Der letzte Fehler steht an der Anlage (ablage_fehler).
 *  - Dateitypen, die Paperless nicht annimmt (z. B. ZIP), bleiben mit Hinweis im Portal (ablage_versuch = BLEIBT).
 *  - Dieselbe Datei an mehreren Stellen (Thema → TOP, wieder geparkt) wird nur einmal abgelegt: Suche über die Prüfsumme.
 *  - Öffnen: das Portal reicht das Original aus Paperless durch – Vorstand, Helfer und „Meine Aufgaben“ brauchen keinen
 *    Paperless-Zugang; die Rechteprüfung bleibt bei der jeweiligen Route.
 *  - Löschen im Portal löst nur die Verknüpfung, das Dokument bleibt in Paperless.
 *  - Ohne eingerichtetes Paperless bleibt alles wie bisher im Portal.
 *
 * Bilder, die in einer Folie hochgeladen werden (art = 'BILD'), gehen nicht nach Paperless: Ist Immich eingerichtet
 * (immich.ts), legt derselbe Lauf sie dort im Album ab und das Portal behält nur die Kennung (immich_id); ohne Immich
 * bleiben sie im Portal und ziehen um, sobald Immich eingerichtet wird. Öffnen und Folien holen das Original aus Immich.
 */
import crypto from 'node:crypto';
import type { FastifyReply } from 'fastify';
import { BusinessError } from '../../../../server/src/errors.js';
import { ImmichError } from '../../../../server/src/lib/immich.js';
import { PaperlessError, type Paperless } from '../../../../server/src/lib/paperless.js';
import { kontextAblegen } from '../../../../server/src/lib/paperless-mapping.js';
import { heute } from '../format.js';
import { tcoSchnittstelle } from '../hinweise.js';
import { IMMICH_NAME, immichBild, immichLesen, V_IMMICH } from '../immich.js';
import { K } from '../paperless-kontexte.js';
import { DB, paperless, plAktiv, vereinLesen, type Verein } from '../verein.js';
import { sitzungNr } from './regeln.js';

export type AnlageTabelle = 'vs_anlagen' | 'vs_themen_anlagen' | 'cl_anlagen' | 'lsvs_anlagen';
const TABELLEN: AnlageTabelle[] = ['vs_anlagen', 'vs_themen_anlagen', 'cl_anlagen', 'lsvs_anlagen'];
/** Ablagekontext je Tabelle: Dokumente am Lauf der LSVS-Bestandsmeldung haben eine eigene Regel */
const kontextVon = (t: AnlageTabelle) => (t === 'lsvs_anlagen' ? K.lsvsBestaetigung : K.vsAnlage);
/** ablage_versuch für Dateien, die im Portal bleiben (Dateityp) */
export const BLEIBT = 99;

/**
 * Dateitypen, die Paperless-ngx annimmt: PDF, Bilder, Text; Office-Dateien und E-Mails über Tika (im Stack eingeschaltet).
 * Alles andere (ZIP, Audio, Video, unbekannte Binärdateien) bleibt im Portal.
 * Markdown und HTML bleiben ebenfalls im Portal: Paperless erkennt den Typ am Inhalt, Markdown mit HTML-Tags (<br>, Tabellen)
 * hält es für text/html und lehnt es ab. Markdown-Anlagen sind fast immer die Quelldatei eines importierten Altprotokolls –
 * das eigentliche Protokoll kommt beim Freigeben als PDF nach Paperless.
 */
export function paperlessNimmt(mime: string): boolean {
  const m = mime.toLowerCase().split(';')[0].trim();
  if (m === 'text/markdown' || m === 'text/x-markdown' || m === 'text/html') return false;
  if (m === 'application/pdf' || m.startsWith('text/') || m === 'message/rfc822') return true;
  if (/^image\/(png|jpe?g|gif|tiff|webp|bmp)$/.test(m)) return true;
  return /^application\/(msword|rtf|vnd\.ms-(excel|powerpoint)|vnd\.openxmlformats-officedocument\.|vnd\.oasis\.opendocument\.)/.test(m);
}

/** Wartezeit bis zum nächsten Versuch: 5 Minuten, dann doppelt so lang, höchstens 24 Stunden */
export const wartezeitMinuten = (versuch: number) => Math.min(5 * 2 ** Math.max(0, versuch - 1), 24 * 60);

export interface AnlageDatei {
  dateiname: string; mime: string; inhalt: Uint8Array | null; paperless_id: number | null;
  /** Bild liegt in Immich (in einer Folie hochgeladen) */
  immich_id?: string | null;
  /** Paperless-Dokument mit Versionen (abgelegtes Protokoll): die jüngste Version öffnen bzw. genau diese Version (id) */
  version?: 'NEUESTE' | number;
}

/** Inhalt einer Anlage: noch im Portal oder als Original aus Paperless */
export async function anlageInhalt(a: AnlageDatei, v?: Verein): Promise<Buffer> {
  if (a.inhalt) return Buffer.from(a.inhalt);
  if (a.immich_id) {
    const i = await immichLesen();
    if (!i) throw new BusinessError('Das Bild liegt in Immich, Immich ist aber nicht eingerichtet (Administration → Schnittstellen).');
    try {
      return await immichBild(i.immich, a.immich_id);
    } catch (e) {
      if (e instanceof ImmichError && e.status === 404) throw new BusinessError(`„${a.dateiname}“ gibt es in Immich nicht mehr.`, 404);
      throw new BusinessError(`„${a.dateiname}“ konnte nicht aus Immich geladen werden: ${(e as Error).message}`, 502);
    }
  }
  if (!a.paperless_id) throw new BusinessError('Zu dieser Anlage gibt es keine Datei.', 404);
  const ver = v ?? await vereinLesen();
  if (!plAktiv(ver)) throw new BusinessError('Die Datei liegt in Paperless, Paperless ist aber nicht eingerichtet (Administration → Schnittstellen).');
  try {
    const pl = paperless(ver);
    const id = a.version === 'NEUESTE' ? await pl.neuesteVersion(a.paperless_id) : typeof a.version === 'number' ? a.version : a.paperless_id;
    return (await pl.download(id, true)).data;
  } catch (e) {
    if (e instanceof PaperlessError && e.status === 404) throw new BusinessError(`„${a.dateiname}“ gibt es in Paperless nicht mehr (Dokument ${a.paperless_id}).`, 404);
    throw new BusinessError(`„${a.dateiname}“ konnte nicht aus Paperless geladen werden: ${(e as Error).message}`, 502);
  }
}

/** Anlage im Browser öffnen (gemeinsam für Sitzung, Thema und Meine Aufgaben – die Rechte prüft die Route) */
export async function anlageSenden(reply: FastifyReply, a: AnlageDatei & { url?: string | null }) {
  if (a.url) return reply.redirect(a.url);
  const daten = await anlageInhalt(a);
  const mime = a.mime === 'text/markdown' ? 'text/plain; charset=utf-8' : a.mime;
  return reply.type(mime).header('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(a.dateiname)}`).send(daten);
}

/** Spalten zum Lesen einer Anlagendatei (mit Verknüpfung) */
export const DATEI_SPALTEN = 'dateiname, mime, inhalt, url, paperless_id, immich_id';
export const dateiAus = (r: Record<string, unknown>): AnlageDatei & { url: string | null } => ({
  dateiname: r.dateiname as string, mime: r.mime as string, inhalt: (r.inhalt as Uint8Array | null) ?? null,
  paperless_id: r.paperless_id == null ? null : Number(r.paperless_id), url: (r.url as string | null) ?? null,
  immich_id: (r.immich_id as string | null) ?? null,
});

/** Platzhalter für die Zuordnung: woran hängt die Anlage */
async function werte(t: AnlageTabelle, id: number, v: Verein): Promise<Record<string, unknown> | null> {
  if (t === 'lsvs_anlagen') {
    const [l] = await DB`select a.dateiname, a.erstellt_von, (a.erstellt_am at time zone 'Europe/Berlin')::date::text as datum,
                                l.id as lauf, l.stichtag::text as stichtag
                           from tco.lsvs_anlagen a join tco.lsvs_laeufe l on l.id = a.lauf_id where a.id = ${id}`;
    if (!l) return null;
    const jahr = Number(String(l.stichtag).slice(0, 4));
    return {
      datei: l.dateiname, bezug: `LSVS-Bestandsmeldung ${jahr} (Lauf ${l.lauf})`, art: 'LSVS-Bestandsmeldung', jahr, stichtag: l.stichtag, lauf: l.lauf,
      von: (l.erstellt_von as string) || 'unbekannt', datum: l.datum, verein: v.name, heute: heute(),
    };
  }
  const [r] = t === 'vs_anlagen'
    ? await DB`select a.dateiname, a.erstellt_von, (a.erstellt_am at time zone 'Europe/Berlin')::date::text as datum,
                      s.jahr, s.lfd, s.reihe, s.titel as sitzung, tp.titel as top
                 from tco.vs_anlagen a join tco.vs_sitzungen s on s.id = a.sitzung_id left join tco.vs_tops tp on tp.id = a.top_id where a.id = ${id}`
    : t === 'cl_anlagen'
    ? await DB`select a.dateiname, a.erstellt_von, (a.erstellt_am at time zone 'Europe/Berlin')::date::text as datum,
                      c.titel as checkliste, sc.titel as punkt
                 from tco.cl_anlagen a join tco.cl_checklisten c on c.id = a.checkliste_id left join tco.cl_schritte sc on sc.id = a.schritt_id where a.id = ${id}`
    : await DB`select a.dateiname, a.erstellt_von, (a.erstellt_am at time zone 'Europe/Berlin')::date::text as datum,
                      th.titel as thema, sc.titel as schritt, th.nur_projekt, pj.bezeichnung as projekt
                 from tco.vs_themen_anlagen a join tco.vs_themen th on th.id = a.thema_id left join tco.vs_schritte sc on sc.id = a.schritt_id
                 left join tco.hh_projekt pj on pj.id = th.projekt_id where a.id = ${id}`;
  if (!r) return null;
  let bezug: string, art: string;
  if (t === 'vs_anlagen') {
    bezug = `${sitzungNr(Number(r.jahr), Number(r.lfd), (r.reihe as string) ?? 'VS')} ${r.sitzung}${r.top ? ` – TOP „${r.top}“` : ''}`;
    art = r.top ? 'Tagesordnungspunkt' : 'Sitzung';
  } else if (t === 'cl_anlagen') {
    bezug = `Checkliste „${r.checkliste}“${r.punkt ? `, Punkt „${r.punkt}“` : ''}`;
    art = r.punkt ? 'Checklistenpunkt' : 'Checkliste';
  } else if (r.nur_projekt && r.projekt) {
    // Projektthema (App „Projekte“): Dokumente direkt zum Projekt bzw. zu einem Vorgang
    bezug = `Projekt „${r.projekt}“${r.schritt ? `, Vorgang „${r.schritt}“` : ''}`;
    art = r.schritt ? 'Aufgabe' : 'Projekt';
  } else {
    bezug = `Thema „${r.thema}“${r.schritt ? `, Aufgabe „${r.schritt}“` : ''}`;
    art = r.schritt ? 'Aufgabe' : 'Thema';
  }
  return { datei: r.dateiname, bezug, art, von: (r.erstellt_von as string) || 'unbekannt', datum: r.datum, verein: v.name, heute: heute() };
}

/** Paperless lehnt den Dateityp ab („File type … not supported“): erneut versuchen hilft nicht, die Datei bleibt im Portal */
export const typAbgelehnt = (msg: string) => /file type .* not supported|unsupported (file|mime) type/i.test(msg);

/** Dokumentnummer aus der Paperless-Meldung „… is a duplicate of … (#123)“ */
const duplikatVon = (msg: string) => (/duplicate|duplikat/i.test(msg) ? Number(/#(\d+)/.exec(msg)?.[1]) || null : null);

/** eine Anlage nach Paperless geben; Rückgabe: Dokumentnummer, null = Paperless verarbeitet noch */
async function ablegenEine(pl: Paperless, t: AnlageTabelle, id: number, v: Verein): Promise<{ docId: number | null; warnungen: string[] }> {
  const [a] = await DB.unsafe(`select dateiname, mime, inhalt from tco.${t} where id = $1 and paperless_id is null and inhalt is not null`, [id]);
  if (!a) return { docId: null, warnungen: [] };
  const inhalt = Buffer.from(a.inhalt as Uint8Array);
  const md5 = crypto.createHash('md5').update(inhalt).digest('hex');
  const schon = await pl.dokumentMitPruefsumme(md5).catch(() => null);
  if (schon) return { docId: schon, warnungen: [] };
  const w = await werte(t, id, v);
  if (!w) return { docId: null, warnungen: [] };
  try {
    const r = await kontextAblegen(pl, kontextVon(t), 'tco', w, inhalt, a.dateiname as string, { mime: a.mime as string, warteSekunden: 60 });
    return { docId: r.id, warnungen: r.warnungen };
  } catch (e) {
    const dup = duplikatVon((e as Error).message);
    if (dup && await pl.existiert(dup).catch(() => false)) return { docId: dup, warnungen: [] };
    throw e;
  }
}

export interface AblageLauf { abgelegt: number; fehler: string[]; imPortal: number; offen: number; text: string; immich: number }

/**
 * Offene Anlagen nach Paperless geben. alle = auch die, deren Wartezeit noch läuft (von Hand: „Jetzt ausführen“).
 * Läufe hintereinander (eine Kette je Prozess), damit Hochladen und Job dieselbe Datei nicht doppelt ablegen.
 */
async function lauf(o: { alle?: boolean; max?: number; log?: (t: string, stufe?: 'info' | 'warnung') => void }): Promise<AblageLauf> {
  const v = await vereinLesen();
  const erg: AblageLauf = { abgelegt: 0, fehler: [], imPortal: 0, offen: 0, text: '', immich: 0 };
  const max = o.max ?? 200;
  await bilderNachImmich(erg, { ...o, max });
  if (!plAktiv(v)) { erg.text = [immichText(erg), 'Paperless ist nicht eingerichtet – Anlagen bleiben im Portal.'].filter(Boolean).join(' '); return erg; }
  const pl = paperless(v);
  for (const t of TABELLEN) {
    const ids = await DB.unsafe(`select id, mime, dateiname from tco.${t}
       where paperless_id is null and immich_id is null and art is distinct from 'BILD' and inhalt is not null and ablage_versuch < ${BLEIBT}
         and ($1 or ablage_am is null or ablage_am < now() - make_interval(mins => least(5 * power(2, greatest(ablage_versuch - 1, 0)), 1440)::int))
       order by id limit ${max}`, [!!o.alle]);
    for (const r of ids) {
      const id = Number(r.id);
      if (!paperlessNimmt(r.mime as string)) {
        await DB.unsafe(`update tco.${t} set ablage_versuch = ${BLEIBT}, ablage_am = now(), ablage_fehler = $2 where id = $1`,
          [id, `Dateityp ${r.mime} nimmt Paperless nicht an – die Datei bleibt im Portal.`]);
        erg.imPortal++;
        o.log?.(`„${r.dateiname}“ bleibt im Portal (Dateityp ${r.mime}).`);
        continue;
      }
      try {
        const { docId, warnungen } = await ablegenEine(pl, t, id, v);
        for (const w of warnungen) o.log?.(`„${r.dateiname}“: ${w}`, 'warnung');
        if (docId) {
          // inhalt erst mit bestätigter Dokumentnummer leeren
          await DB.unsafe(`update tco.${t} set paperless_id = $2, inhalt = null, ablage_fehler = null, ablage_am = now(), ablage_versuch = ablage_versuch + 1
                            where id = $1 and paperless_id is null`, [id, docId]);
          erg.abgelegt++;
          o.log?.(`„${r.dateiname}“ in Paperless abgelegt (Dokument ${docId}).`);
        } else {
          await DB.unsafe(`update tco.${t} set ablage_fehler = $2, ablage_am = now(), ablage_versuch = ablage_versuch + 1 where id = $1`,
            [id, 'Paperless verarbeitet die Datei noch – sie wird beim nächsten Lauf verknüpft.']);
          erg.offen++;
        }
      } catch (e) {
        const msg = (e as Error).message.slice(0, 500);
        if (typAbgelehnt(msg)) {
          // kein täglicher Neuversuch: die Datei bleibt dauerhaft im Portal (wie ZIP)
          await DB.unsafe(`update tco.${t} set ablage_versuch = ${BLEIBT}, ablage_am = now(), ablage_fehler = $2 where id = $1`,
            [id, `Paperless nimmt diesen Dateityp nicht an – die Datei bleibt im Portal. (${msg})`]);
          erg.imPortal++;
          o.log?.(`„${r.dateiname}“ bleibt im Portal (Paperless lehnt den Dateityp ab).`);
          continue;
        }
        await DB.unsafe(`update tco.${t} set ablage_fehler = $2, ablage_am = now(), ablage_versuch = ablage_versuch + 1 where id = $1`, [id, msg]);
        erg.fehler.push(`„${r.dateiname}“: ${msg}`);
        o.log?.(`„${r.dateiname}“: ${msg}`, 'warnung');
      }
    }
  }
  erg.text = [
    immichText(erg),
    erg.abgelegt ? `${erg.abgelegt} Anlage${erg.abgelegt === 1 ? '' : 'n'} in Paperless abgelegt.` : '',
    erg.offen ? `${erg.offen} in Verarbeitung.` : '',
    erg.imPortal ? `${erg.imPortal} bleibt im Portal (Dateityp).` : '',
    erg.fehler.length ? `${erg.fehler.length} fehlgeschlagen, neuer Versuch folgt.` : '',
  ].filter(Boolean).join(' ') || 'Keine offenen Anlagen.';
  return erg;
}

const immichText = (e: AblageLauf) => (e.immich ? `${e.immich} Bild${e.immich === 1 ? '' : 'er'} in Immich abgelegt.` : '');

/**
 * In Folien hochgeladene Bilder (art = 'BILD') nach Immich geben und ins Album legen; ohne eingerichtetes Immich bleiben sie
 * im Portal. Fehler stehen an der Anlage, der nächste Lauf versucht es erneut (Wartezeit wie bei Paperless).
 */
async function bilderNachImmich(erg: AblageLauf, o: { alle?: boolean; max: number; log?: (t: string, stufe?: 'info' | 'warnung') => void }): Promise<void> {
  const i = await immichLesen();
  if (!i) return;
  let albumId: string | null = null;
  for (const t of TABELLEN) {
    const rows = await DB.unsafe(`select id, mime, dateiname, inhalt, erstellt_am from tco.${t}
       where art = 'BILD' and immich_id is null and paperless_id is null and inhalt is not null
         and ($1 or ablage_am is null or ablage_am < now() - make_interval(mins => least(5 * power(2, greatest(ablage_versuch - 1, 0)), 1440)::int))
       order by id limit ${o.max}`, [!!o.alle]);
    for (const r of rows) {
      const id = Number(r.id);
      try {
        const neu = await tcoSchnittstelle(V_IMMICH, IMMICH_NAME, async () => {
          const b = await i.immich.hochladen(Buffer.from(r.inhalt as Uint8Array), r.dateiname as string, r.mime as string, new Date(r.erstellt_am as unknown as Date));
          albumId ??= await i.immich.album(i.album);
          await i.immich.insAlbum(albumId, [b.id]);
          return b.id;
        });
        // inhalt erst mit bestätigter Kennung leeren
        await DB.unsafe(`update tco.${t} set immich_id = $2, inhalt = null, ablage_fehler = null, ablage_am = now(), ablage_versuch = ablage_versuch + 1
                          where id = $1 and immich_id is null`, [id, neu]);
        erg.immich++;
        o.log?.(`„${r.dateiname}“ in Immich abgelegt (Album „${i.album}“).`);
      } catch (e) {
        const msg = (e as Error).message.slice(0, 500);
        await DB.unsafe(`update tco.${t} set ablage_fehler = $2, ablage_am = now(), ablage_versuch = ablage_versuch + 1 where id = $1`, [id, msg]);
        erg.fehler.push(`„${r.dateiname}“: ${msg}`);
        o.log?.(`„${r.dateiname}“: ${msg}`, 'warnung');
      }
    }
  }
}

let kette: Promise<unknown> = Promise.resolve();
export function anlagenAblegen(o: Parameters<typeof lauf>[0] = {}): Promise<AblageLauf> {
  const p = kette.then(() => lauf(o));
  kette = p.catch(() => undefined);
  return p;
}

/** nach dem Hochladen: im Hintergrund ablegen (Fehler stehen an der Anlage, der Job wiederholt) */
export function ablageAnstossen(): void {
  void anlagenAblegen({}).catch(() => undefined);
}

/** Stand der Ablage einer Anlage für die Oberfläche */
export interface AblageStand { paperless_id: number | null; ablage_fehler: string | null }
export const ABLAGE_SPALTEN = 'paperless_id, ablage_fehler';
// immich_id führt nur die Anlagenliste der Sitzung (logik.ts sitzungLesen) – dort entstehen die Folienbilder
export const ablageAus = (r: Record<string, unknown>): AblageStand => ({
  paperless_id: r.paperless_id == null ? null : Number(r.paperless_id), ablage_fehler: (r.ablage_fehler as string | null) ?? null,
});
