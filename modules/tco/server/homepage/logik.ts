/**
 * Vereinshomepage (Issue 640): öffentliche Bausteine, die die Homepage (WordPress-Plugin „TCO Portal“) aus dem Portal holt –
 * Termine, Mitmachen-Knöpfe, Mannschaftsergebnisse, Sponsoren. Öffentlich ist nur, was freigegeben wurde: der Baustein
 * (Veröffentlichen → Homepage-Bausteine) und der einzelne Termin („Auf der Homepage zeigen“) bzw. Sponsor.
 * Keine Namen von Mitgliedern, keine Teilnehmerlisten, keine Einzelergebnisse.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import { KATEGORIEN, type Kategorie } from '../kalender/logik.js';
import { berichtWerten, type SbDaten } from '../sport/spielbericht-logik.js';
import { eigenerVerein } from '../kalender/nuliga-mannschaften.js';
import type { Db } from '../verein.js';

export const BAUSTEINE = ['termine', 'mitmachen', 'ergebnisse', 'sponsoren'] as const;
export type Baustein = typeof BAUSTEINE[number];
export type HpCfg = Record<Baustein, boolean>;

export const LOGO_MAX_BYTES = 1024 * 1024;

export async function hpCfgLesen(db: Db): Promise<HpCfg> {
  const [c] = await db`select hp_termine, hp_mitmachen, hp_ergebnisse, hp_sponsoren from tco.pub_cfg where id = 1`;
  return { termine: !!c?.hp_termine, mitmachen: !!c?.hp_mitmachen, ergebnisse: !!c?.hp_ergebnisse, sponsoren: !!c?.hp_sponsoren };
}
export async function hpCfgSetzen(tx: Db, c: HpCfg, wer: string): Promise<void> {
  await tx`insert into tco.pub_cfg (id, hp_termine, hp_mitmachen, hp_ergebnisse, hp_sponsoren, geaendert_am, geaendert_von)
           values (1, ${c.termine}, ${c.mitmachen}, ${c.ergebnisse}, ${c.sponsoren}, now(), ${wer})
           on conflict (id) do update set hp_termine = excluded.hp_termine, hp_mitmachen = excluded.hp_mitmachen, hp_ergebnisse = excluded.hp_ergebnisse,
                                          hp_sponsoren = excluded.hp_sponsoren, geaendert_am = now(), geaendert_von = excluded.geaendert_von`;
}

// ---------------------------------------------------------------- Termine

export interface HpTermin {
  id: number; titel: string; beginn: string; ende: string | null; ganztags: boolean; ort: string | null; art: string; text: string | null; abgesagt: boolean;
}

/** Beschreibung für die Homepage: ohne Formatzeichen, gekürzt */
export function kurztext(s: string | null | undefined, max = 240): string | null {
  const t = (s ?? '').replace(/[*_#>`]/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  return t.length > max ? `${t.slice(0, max - 1).replace(/\s+\S*$/, '')}…` : t;
}

/** kommende (und heute laufende) Termine mit „Auf der Homepage zeigen“ */
export async function termine(db: Db, anzahl: number): Promise<HpTermin[]> {
  const rows = await db`
    select id, titel, beginn, ende, ganztags, ort, kategorie, beschreibung, abgesagt, (nuliga_id is not null) as meden
      from tco.kal_events
     where homepage and coalesce(ende, beginn) >= date_trunc('day', now() at time zone 'Europe/Berlin') at time zone 'Europe/Berlin'
     order by beginn, id limit ${anzahl}`;
  return rows.map((r) => ({
    id: r.id as number, titel: r.titel as string, beginn: new Date(r.beginn as string).toISOString(), ende: r.ende ? new Date(r.ende as string).toISOString() : null,
    ganztags: !!r.ganztags, ort: (r.ort as string | null) || null, art: KATEGORIEN[r.kategorie as Kategorie] ?? String(r.kategorie),
    // Medenspiele: die Beschreibung nennt Mannschaftsführer und Plätze – das bleibt im Portal
    text: r.meden ? null : kurztext(r.beschreibung as string | null), abgesagt: !!r.abgesagt,
  }));
}

// ---------------------------------------------------------------- Ergebnisse

export interface HpErgebnis { datum: string; mannschaft: string; heim: string; gast: string; punkte: [number, number]; heimspiel: boolean | null; ausgang: 'SIEG' | 'NIEDERLAGE' | 'UNENTSCHIEDEN' | null }

/** Ausgang aus Sicht des eigenen Vereins – ohne eigene Mannschaft am Spieltag null */
export function ausgang(heim: string, gast: string, punkte: [number, number], verein: string | null): Pick<HpErgebnis, 'heimspiel' | 'ausgang'> {
  const wir = (verein ?? '').trim().toLowerCase();
  const heimWir = !!wir && heim.toLowerCase().startsWith(wir);
  const gastWir = !!wir && !heimWir && gast.toLowerCase().startsWith(wir);
  if (!heimWir && !gastWir) return { heimspiel: null, ausgang: null };
  const [unser, ihr] = heimWir ? punkte : [punkte[1], punkte[0]];
  return { heimspiel: heimWir, ausgang: unser > ihr ? 'SIEG' : unser < ihr ? 'NIEDERLAGE' : 'UNENTSCHIEDEN' };
}

/** entschiedene Spieltage, neueste zuerst – nur das Mannschaftsergebnis (Einzelergebnisse und Namen stehen in nuLiga) */
export async function ergebnisse(db: Db, anzahl: number, mannschaft?: string): Promise<HpErgebnis[]> {
  const m = (mannschaft ?? '').trim();
  const rows = await db`
    select t.datum::text as datum, t.liga, t.heim, t.gast, b.daten
      from tco.sb_spieltage t join tco.sb_berichte b on b.spieltag_id = t.id
     where t.datum <= current_date and t.datum >= current_date - 400 ${m ? db`and t.liga ilike ${`%${m.replace(/[%_\\]/g, '\\$&')}%`}` : db``}
     order by t.datum desc, t.id desc limit 300`;
  const teams = await db`select heim, gast from tco.sb_spieltage`;
  // eigener Verein: der in den meisten Spieltagen vorkommt; bei Gleichstand entscheidet der Vereinsname aus den Stammdaten
  const [stamm] = await db`select name from tco.verein where id = 1`;
  const verein = eigenerVerein(teams as unknown as { heim: string; gast: string }[], stamm?.name as string | undefined);
  const out: HpErgebnis[] = [];
  for (const r of rows) {
    if (out.length >= anzahl) break;
    const w = berichtWerten(r.daten as SbDaten);
    if (!w.sieger) continue;
    const punkte = w.summe.punkte as [number, number];
    out.push({ datum: r.datum as string, mannschaft: r.liga as string, heim: r.heim as string, gast: r.gast as string, punkte, ...ausgang(r.heim as string, r.gast as string, punkte, verein) });
  }
  return out;
}

// ---------------------------------------------------------------- Sponsoren

export interface HpSponsor { id: number; name: string; link: string | null; logo: boolean; stand: string | null }

export async function sponsoren(db: Db): Promise<HpSponsor[]> {
  const rows = await db`select id::int as id, name, homepage_link, (logo is not null) as logo, logo_stand from tco.spo_sponsoren
                         where aktiv and homepage order by lower(name), id`;
  return rows.map((r) => ({ id: r.id as number, name: r.name as string, link: (r.homepage_link as string | null) || null, logo: !!r.logo,
    stand: r.logo_stand ? new Date(r.logo_stand as string).toISOString() : null }));
}

/** Logo eines Sponsors; `oeffentlich` = nur, wenn der Sponsor auf der Homepage gezeigt wird */
export async function logoLesen(db: Db, id: number, oeffentlich: boolean): Promise<{ inhalt: Buffer; mime: string } | null> {
  const [r] = await db`select logo, logo_mime from tco.spo_sponsoren where id = ${id} and logo is not null ${oeffentlich ? db`and aktiv and homepage` : db``}`;
  return r ? { inhalt: Buffer.from(r.logo as Uint8Array), mime: r.logo_mime as string } : null;
}

export function logoArt(b: Buffer): string | null {
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

export async function logoSetzen(tx: Db, id: number, inhalt: Buffer, wer: string): Promise<void> {
  const mime = logoArt(inhalt);
  if (!mime) throw new BusinessError('Als Logo gehen PNG, JPG oder WebP.');
  if (inhalt.length > LOGO_MAX_BYTES) throw new BusinessError('Das Logo ist zu groß (höchstens 1 MB).');
  const r = await tx`update tco.spo_sponsoren set logo = ${inhalt}, logo_mime = ${mime}, logo_stand = now(), geaendert_von = ${wer}, updated_at = now() where id = ${id}`;
  if (!r.count) throw new BusinessError('Den Sponsor gibt es nicht (mehr).', 404);
}
export async function logoLoeschen(tx: Db, id: number, wer: string): Promise<void> {
  const r = await tx`update tco.spo_sponsoren set logo = null, logo_mime = null, logo_stand = null, geaendert_von = ${wer}, updated_at = now() where id = ${id}`;
  if (!r.count) throw new BusinessError('Den Sponsor gibt es nicht (mehr).', 404);
}
export async function sponsorHomepageSetzen(tx: Db, id: number, d: { homepage: boolean; link: string | null }, wer: string): Promise<void> {
  const r = await tx`update tco.spo_sponsoren set homepage = ${d.homepage}, homepage_link = ${d.link}, geaendert_von = ${wer}, updated_at = now() where id = ${id}`;
  if (!r.count) throw new BusinessError('Den Sponsor gibt es nicht (mehr).', 404);
}

// ---------------------------------------------------------------- Übersicht für die Einstellungen

/** was die Homepage gerade bekäme – für die Voransicht in den Einstellungen */
export async function stand(db: Db): Promise<{ termine: number; ergebnisse: number; sponsoren: number; sponsoren_ohne_logo: number }> {
  const [t] = await db`select count(*)::int as n from tco.kal_events where homepage and coalesce(ende, beginn) >= now() - interval '1 day'`;
  const s = await sponsoren(db);
  return { termine: t.n as number, ergebnisse: (await ergebnisse(db, 50)).length, sponsoren: s.length, sponsoren_ohne_logo: s.filter((x) => !x.logo).length };
}
