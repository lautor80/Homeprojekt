/**
 * Veröffentlichen – Datenzugriff und Ablauf: Beiträge, Bilder mit Bildrechten, Kanäle, Freigabe im Vier-Augen-Prinzip,
 * Übertragung zur Homepage (WordPress), auf die Facebook-Seite und zu Instagram, geplante Veröffentlichung (Job), tägliche Prüfung des
 * Facebook-Zugangs, Vorlagen aus Termin und Spielbericht, Arbeitsvorrat.
 * Regeln ohne Datenbank in ./regeln.ts, die Schnittstellen in ./wordpress.ts, ./facebook.ts und ./instagram.ts.
 */
import { randomBytes } from 'node:crypto';
import { BusinessError } from '../../../../server/src/errors.js';
import { withChange, type ChangeContext } from '../../../../server/src/db.js';
import type { Aufgabe } from '../../../../server/src/lib/arbeitsvorrat.js';
import { verbindungLesen } from '../../../../server/src/lib/verbindungen.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { heute } from '../format.js';
import type { Db } from '../verein.js';
import { berichtWerten, type SbDaten } from '../sport/spielbericht-logik.js';
import { eigenerVereinAus } from '../sport/spielbericht.js';
import {
  alterAm, altText, ausSpielergebnis, ausTermin, bildrechtePruefen, BILDER_MAX, einreichenFehler, fbText, igFehler, igText, KANAELE, KANAELE_FERTIG, KANAL_TEXT, kategorienAutomatisch, PUB_SEITE, vierAugen, wpInhalt, zuordnungGueltig, zuordnungKeys,
  type BildInfo, type Bildrechte, type Kanal, type KanalStatus, type PersonInfo, type Status, type Zuordnung, type ZuordnungKey,
} from './regeln.js';
import {
  beitragSenden, beitragStand, beitragZuruecknehmen, jahrSchlagwort, kategorienLesen, medienAlt, medienHochladen, ohneAbonnentenMail, V_WORDPRESS, WpFehler, type WpMedium,
} from './wordpress.js';
import {
  fbBeitragAendern, fbBeitragAnlegen, fbBeitragLoeschen, fbBildHochladen, fbEingerichtet, FbFehler, fbPruefen, fbTokenStand, V_FACEBOOK,
} from './facebook.js';
import { igBeitragAnlegen, igBeitragLoeschen, IG_WARTEN, type IgWarten } from './instagram.js';
import { BildFehler, fuerInstagram } from './instagram-bild.js';

export interface Wer { name: string; id: string | null }

export interface Cfg { wp_status: 'draft' | 'publish'; wp_zuordnung: Zuordnung }
export async function cfgLesen(db: Db): Promise<Cfg> {
  const [c] = await db`select wp_status, wp_zuordnung from tco.pub_cfg where id = 1`;
  return { wp_status: (c?.wp_status ?? 'draft') as Cfg['wp_status'], wp_zuordnung: (c?.wp_zuordnung as Zuordnung | null) ?? {} };
}
export async function cfgSetzen(tx: Db, c: Cfg, wer: Wer): Promise<void> {
  await tx`insert into tco.pub_cfg (id, wp_status, wp_zuordnung, geaendert_am, geaendert_von) values (1, ${c.wp_status}, ${tx.json(c.wp_zuordnung as never)}, now(), ${wer.name})
           on conflict (id) do update set wp_status = excluded.wp_status, wp_zuordnung = excluded.wp_zuordnung, geaendert_am = now(), geaendert_von = excluded.geaendert_von`;
}

// ---------------------------------------------------------------- Lesen

export interface KanalZeile {
  kanal: Kanal; aktiv: boolean; text: string | null; kategorien: number[] | null; status: KanalStatus;
  extern_id: string | null; extern_link: string | null; extern_status: string | null; fehler: string | null; veroeffentlicht_am: string | null;
}
export interface BildZeile extends BildInfo { mime: string; groesse: number }
export interface Kopf {
  id: number; titel: string; text: string; link: string | null; herkunft: string; herkunft_id: number | null; status: Status;
  geplant_am: string | null; rueckgabe_text: string | null; rueckgabe_am: string | null; rueckgabe_von: string | null;
  eingereicht_am: string | null; eingereicht_von: string | null; freigegeben_am: string | null; freigegeben_von: string | null;
  veroeffentlicht_am: string | null; erstellt_am: string; erstellt_von: string | null; erstellt_user: string | null;
  geaendert_am: string; geaendert_von: string | null; geaendert_user: string | null;
}
export interface Beitrag extends Kopf { bilder: BildZeile[]; kanaele: KanalZeile[]; bildrechte: Bildrechte; fehlt: string[]; zuordnung: ZuordnungKey[] }

async function kopfLesen(db: Db, id: number, sperren = false): Promise<Kopf> {
  const [k] = await db`
    select id, titel, text, link, herkunft, herkunft_id, status, geplant_am::text as geplant_am, rueckgabe_text, rueckgabe_am::text as rueckgabe_am,
           rueckgabe_von, eingereicht_am::text as eingereicht_am, eingereicht_von, freigegeben_am::text as freigegeben_am, freigegeben_von,
           veroeffentlicht_am::text as veroeffentlicht_am, erstellt_am::text as erstellt_am, erstellt_von, erstellt_user::text as erstellt_user,
           geaendert_am::text as geaendert_am, geaendert_von, geaendert_user::text as geaendert_user
      from tco.pub_beitraege where id = ${id} ${sperren ? db`for update` : db``}`;
  if (!k) throw new BusinessError('Diesen Beitrag gibt es nicht (mehr).', 404);
  return k as unknown as Kopf;
}

async function personenZu(db: Db, adrnrn: string[], stichtag: string): Promise<Map<string, PersonInfo>> {
  if (!adrnrn.length) return new Map();
  const rows = await db`select adrnr, trim(concat_ws(' ', vorname, nachname)) as name, geburtsdatum::text as geb, coalesce(checkbox2, '') = 'J' as ok
                          from tco.mitglieder where adrnr = any(${adrnrn})`;
  return new Map(rows.map((r) => [r.adrnr as string, { adrnr: r.adrnr as string, name: (r.name as string) || (r.adrnr as string), einwilligung: !!r.ok, alter: alterAm(r.geb as string | null, stichtag) }]));
}

async function bilderLesen(db: Db, id: number, stichtag: string): Promise<BildZeile[]> {
  const bilder = await db`select id, pos, dateiname, alt, mime, groesse, personen, extern_ok from tco.pub_bilder where beitrag_id = ${id} order by pos, id`;
  const pers = await db`select p.bild_id, p.adrnr from tco.pub_bild_personen p join tco.pub_bilder b on b.id = p.bild_id where b.beitrag_id = ${id} order by p.adrnr`;
  const info = await personenZu(db, [...new Set(pers.map((p) => p.adrnr as string))], stichtag);
  return bilder.map((b) => ({
    id: b.id as number, pos: b.pos as number, dateiname: b.dateiname as string, alt: b.alt as string | null, mime: b.mime as string, groesse: b.groesse as number,
    personen: b.personen as boolean | null, extern_ok: b.extern_ok as boolean,
    markiert: pers.filter((p) => p.bild_id === b.id).map((p) => info.get(p.adrnr as string) ?? { adrnr: p.adrnr as string, name: `${p.adrnr} (nicht im Mitgliederstamm)`, einwilligung: false, alter: null }),
  }));
}

async function kanaeleLesen(db: Db, id: number): Promise<KanalZeile[]> {
  const rows = await db`select kanal, aktiv, text, kategorien, status, extern_id, extern_link, extern_status, fehler, veroeffentlicht_am::text as veroeffentlicht_am
                          from tco.pub_kanaele where beitrag_id = ${id}`;
  const map = new Map(rows.map((r) => [r.kanal as Kanal, r as unknown as KanalZeile]));
  return KANAELE.map((k) => map.get(k) ?? {
    kanal: k, aktiv: false, text: null, kategorien: null, status: 'OFFEN', extern_id: null, extern_link: null, extern_status: null, fehler: null, veroeffentlicht_am: null,
  });
}

/** wonach der Beitrag auf der Homepage einsortiert wird: Mannschaft des Spielberichts bzw. Art des Termins */
async function zuordnungLesen(db: Db, k: Kopf): Promise<ZuordnungKey[]> {
  if (k.herkunft === 'SPIELBERICHT') {
    const [s] = await db`select liga from tco.sb_spieltage where id = ${k.herkunft_id}`;
    return zuordnungKeys({ herkunft: k.herkunft, liga: s?.liga as string | undefined });
  }
  if (k.herkunft === 'TERMIN') {
    const [e] = await db`select kategorie, titel from tco.kal_events where id = ${k.herkunft_id}`;
    return zuordnungKeys({ herkunft: k.herkunft, termin_art: e?.kategorie as string | undefined, termin_titel: e?.titel as string | undefined });
  }
  return zuordnungKeys({ herkunft: k.herkunft });
}

export async function beitragLesen(db: Db, id: number, stichtag = heute()): Promise<Beitrag> {
  const k = await kopfLesen(db, id);
  const bilder = await bilderLesen(db, id, stichtag);
  const kanaele = await kanaeleLesen(db, id);
  const bildrechte = bildrechtePruefen(bilder, `${k.titel}\n${k.text}`);
  // Facebook und Instagram kennen keinen Entwurf und keine Warteschlange: ohne eingerichteten Zugang lässt sich der Kanal nicht wählen
  const meta = kanaele.filter((x) => (x.kanal === 'FACEBOOK' || x.kanal === 'INSTAGRAM') && x.aktiv).map((x) => x.kanal);
  const ohne: Kanal[] = meta.length && !(await facebookBereit()) ? meta : [];
  const ig = kanaele.find((x) => x.kanal === 'INSTAGRAM');
  const igF = ig?.aktiv ? igFehler(igText(k, ig.text), bilder) : [];
  return { ...k, bilder, kanaele, bildrechte, fehlt: einreichenFehler({ titel: k.titel, text: k.text, kanaele }, bildrechte, ohne, igF), zuordnung: await zuordnungLesen(db, k) };
}

export interface ListenZeile {
  id: number; titel: string; status: Status; herkunft: string; geplant_am: string | null; veroeffentlicht_am: string | null; geaendert_am: string;
  erstellt_von: string | null; eingereicht_von: string | null; freigegeben_von: string | null; bilder: number; rueckgabe_text: string | null;
  kanaele: { kanal: Kanal; status: KanalStatus; link: string | null; fehler: string | null }[];
}
export async function liste(db: Db): Promise<ListenZeile[]> {
  const rows = await db`
    select b.id, b.titel, b.status, b.herkunft, b.geplant_am::text as geplant_am, b.veroeffentlicht_am::text as veroeffentlicht_am,
           b.geaendert_am::text as geaendert_am, b.erstellt_von, b.eingereicht_von, b.freigegeben_von, b.rueckgabe_text,
           (select count(*)::int from tco.pub_bilder x where x.beitrag_id = b.id) as bilder,
           coalesce((select json_agg(json_build_object('kanal', k.kanal, 'status', k.status, 'link', k.extern_link, 'fehler', k.fehler) order by k.kanal)
                       from tco.pub_kanaele k where k.beitrag_id = b.id and k.aktiv), '[]') as kanaele
      from tco.pub_beitraege b
     order by case b.status when 'ZUR_FREIGABE' then 0 when 'ENTWURF' then 1 when 'GEPLANT' then 2 else 3 end,
              coalesce(b.veroeffentlicht_am, b.geaendert_am) desc, b.id desc`;
  return rows as unknown as ListenZeile[];
}

// ---------------------------------------------------------------- Pflege

/** kategorien: null = automatisch nach der Zuordnung in den Einstellungen */
export interface KanalEingabe { kanal: Kanal; aktiv: boolean; text: string | null; kategorien: number[] | null }
export interface Eingabe { titel: string; text: string; link: string | null; geplant_am: string | null; kanaele: KanalEingabe[] }

async function entwurf(tx: Db, id: number): Promise<Kopf> {
  const k = await kopfLesen(tx, id, true);
  if (k.status !== 'ENTWURF') {
    throw new BusinessError(k.status === 'VEROEFFENTLICHT' || k.status === 'GEPLANT'
      ? 'Der Beitrag ist freigegeben – zum Ändern erst „Überarbeiten“ wählen.' : 'Der Beitrag liegt zur Freigabe – zum Ändern erst zurückgeben lassen.', 409);
  }
  return k;
}
async function beruehrt(tx: Db, id: number, wer: Wer) {
  await tx`update tco.pub_beitraege set geaendert_am = now(), geaendert_von = ${wer.name}, geaendert_user = ${wer.id} where id = ${id}`;
}

async function kanaeleSchreiben(tx: Db, id: number, kanaele: KanalEingabe[]) {
  for (const k of kanaele) {
    await tx`insert into tco.pub_kanaele (beitrag_id, kanal, aktiv, text, kategorien) values (${id}, ${k.kanal}, ${k.aktiv}, ${k.text || null}, ${k.kategorien}::int[])
             on conflict (beitrag_id, kanal) do update set aktiv = excluded.aktiv, text = excluded.text, kategorien = excluded.kategorien, geaendert_am = now()`;
  }
}

export const facebookBereit = async (): Promise<boolean> => fbEingerichtet(await verbindungLesen(V_FACEBOOK));

/**
 * Vorgabe der Kanäle eines neuen Beitrags: die Homepage an, Facebook nur, wenn der Zugang eingerichtet ist. Instagram bleibt
 * aus – nicht jeder Beitrag hat ein Bild, und ein Instagram-Beitrag lässt sich nicht nachträglich ändern.
 */
export const kanaeleVorgabe = async (): Promise<KanalEingabe[]> => {
  const fb = await facebookBereit();
  return KANAELE.map((k) => ({ kanal: k, aktiv: k === 'FACEBOOK' ? fb : k === 'INSTAGRAM' ? false : KANAELE_FERTIG.includes(k), text: null, kategorien: null }));
};

export async function anlegen(tx: Db, d: Eingabe & { herkunft?: string; herkunft_id?: number | null }, wer: Wer): Promise<number> {
  const [r] = await tx`
    insert into tco.pub_beitraege (titel, text, link, geplant_am, herkunft, herkunft_id, erstellt_von, erstellt_user, geaendert_von, geaendert_user)
    values (${d.titel}, ${d.text}, ${d.link}, ${d.geplant_am}, ${d.herkunft ?? 'FREI'}, ${d.herkunft_id ?? null}, ${wer.name}, ${wer.id}, ${wer.name}, ${wer.id})
    returning id`;
  const id = r.id as number;
  await kanaeleSchreiben(tx, id, d.kanaele.length ? d.kanaele : await kanaeleVorgabe());
  return id;
}

export async function aendern(tx: Db, id: number, d: Eingabe, wer: Wer): Promise<void> {
  await entwurf(tx, id);
  await tx`update tco.pub_beitraege set titel = ${d.titel}, text = ${d.text}, link = ${d.link}, geplant_am = ${d.geplant_am} where id = ${id}`;
  await kanaeleSchreiben(tx, id, d.kanaele);
  await beruehrt(tx, id, wer);
}

export async function loeschen(tx: Db, id: number): Promise<string> {
  const k = await entwurf(tx, id);
  const [l] = await tx`select count(*)::int as n from tco.pub_kanaele where beitrag_id = ${id} and status = 'OK' and extern_id is not null`;
  if (l.n) throw new BusinessError('Der Beitrag steht noch auf der Homepage, bei Facebook oder Instagram – bitte erst dort zurücknehmen.', 409);
  await tx`delete from tco.pub_beitraege where id = ${id}`;
  return k.titel || `Beitrag ${id}`;
}

// ---------------------------------------------------------------- Bilder

export async function bildHinzufuegen(tx: Db, id: number, b: { dateiname: string; mime: string; inhalt: Buffer; immich_id?: string | null }, wer: Wer): Promise<number> {
  await entwurf(tx, id);
  const [s] = await tx`select count(*)::int as n, coalesce(max(pos), -1)::int as pos from tco.pub_bilder where beitrag_id = ${id}`;
  if (s.n >= BILDER_MAX) throw new BusinessError(`Höchstens ${BILDER_MAX} Bilder je Beitrag.`);
  const [r] = await tx`insert into tco.pub_bilder (beitrag_id, pos, dateiname, mime, groesse, inhalt, immich_id)
                       values (${id}, ${s.pos + 1}, ${b.dateiname}, ${b.mime}, ${b.inhalt.length}, ${b.inhalt}, ${b.immich_id ?? null}) returning id`;
  await beruehrt(tx, id, wer);
  return r.id as number;
}

/** alt: undefined = unverändert */
export interface BildEingabe { alt?: string | null; personen: boolean | null; extern_ok: boolean; adrnrn: string[] }
async function bildDesBeitrags(tx: Db, id: number, bildId: number) {
  const [b] = await tx`select id from tco.pub_bilder where id = ${bildId} and beitrag_id = ${id}`;
  if (!b) throw new BusinessError('Dieses Bild gibt es nicht (mehr).', 404);
}
export async function bildAendern(tx: Db, id: number, bildId: number, d: BildEingabe, wer: Wer): Promise<void> {
  await entwurf(tx, id);
  await bildDesBeitrags(tx, id, bildId);
  const adrnrn = d.personen ? [...new Set(d.adrnrn)] : [];
  if (adrnrn.length) {
    const da = await tx`select adrnr from tco.mitglieder where adrnr = any(${adrnrn})`;
    const fehlt = adrnrn.filter((a) => !da.some((x) => x.adrnr === a));
    if (fehlt.length) throw new BusinessError(`Im Mitgliederstamm nicht gefunden: ${fehlt.join(', ')}.`);
  }
  await tx`update tco.pub_bilder set personen = ${d.personen}, extern_ok = ${!!d.personen && d.extern_ok} where id = ${bildId}`;
  if (d.alt !== undefined) await tx`update tco.pub_bilder set alt = ${d.alt} where id = ${bildId}`;
  await tx`delete from tco.pub_bild_personen where bild_id = ${bildId} and not (adrnr = any(${adrnrn}))`;
  for (const a of adrnrn) await tx`insert into tco.pub_bild_personen (bild_id, adrnr) values (${bildId}, ${a}) on conflict do nothing`;
  await beruehrt(tx, id, wer);
}
export async function bildVerschieben(tx: Db, id: number, bildId: number, richtung: -1 | 1, wer: Wer): Promise<void> {
  await entwurf(tx, id);
  await bildDesBeitrags(tx, id, bildId);
  const ids = (await tx`select id from tco.pub_bilder where beitrag_id = ${id} order by pos, id`).map((r) => r.id as number);
  const i = ids.indexOf(bildId), j = i + richtung;
  if (j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  for (let p = 0; p < ids.length; p++) await tx`update tco.pub_bilder set pos = ${p} where id = ${ids[p]}`;
  await beruehrt(tx, id, wer);
}
export async function bildLoeschen(tx: Db, id: number, bildId: number, wer: Wer): Promise<void> {
  await entwurf(tx, id);
  await bildDesBeitrags(tx, id, bildId);
  await tx`delete from tco.pub_bilder where id = ${bildId}`;
  await beruehrt(tx, id, wer);
}
export async function bildInhalt(db: Db, id: number, bildId: number): Promise<{ mime: string; inhalt: Buffer; dateiname: string } | null> {
  const [b] = await db`select mime, inhalt, dateiname from tco.pub_bilder where id = ${bildId} and beitrag_id = ${id}`;
  return b ? { mime: b.mime as string, inhalt: Buffer.from(b.inhalt as Uint8Array), dateiname: b.dateiname as string } : null;
}

/** Mitglieder zum Markieren auf Bildern: Name, minderjährig, Einwilligung – kein Geburtsdatum */
export async function personenAuswahl(db: Db, stichtag = heute()): Promise<{ adrnr: string; name: string; minderjaehrig: boolean; einwilligung: boolean }[]> {
  const rows = await db`select adrnr, trim(concat_ws(' ', vorname, nachname)) as name, geburtsdatum::text as geb, coalesce(checkbox2, '') = 'J' as ok
                          from tco.mitglieder
                         where trim(concat_ws(' ', vorname, nachname)) <> '' and (austritt is null or austritt >= ${stichtag}::date - 365)
                         order by lower(nachname), lower(vorname), adrnr`;
  return rows.map((r) => {
    const a = alterAm(r.geb as string | null, stichtag);
    return { adrnr: r.adrnr as string, name: r.name as string, minderjaehrig: a !== null && a < 18, einwilligung: !!r.ok };
  });
}

// ---------------------------------------------------------------- Ablauf

export async function einreichen(tx: Db, id: number, wer: Wer): Promise<void> {
  await entwurf(tx, id);
  const b = await beitragLesen(tx, id);
  if (b.fehlt.length) throw new BusinessError(`Noch nicht bereit zur Freigabe: ${b.fehlt.join(' ')}`);
  await tx`update tco.pub_beitraege set status = 'ZUR_FREIGABE', eingereicht_am = now(), eingereicht_von = ${wer.name},
                  rueckgabe_text = null, rueckgabe_am = null, rueckgabe_von = null where id = ${id}`;
}

export async function zurueckgeben(tx: Db, id: number, kommentar: string, wer: Wer): Promise<void> {
  const k = await kopfLesen(tx, id, true);
  if (k.status !== 'ZUR_FREIGABE' && k.status !== 'GEPLANT') throw new BusinessError('Zurückgeben geht nur bei Beiträgen, die zur Freigabe liegen oder geplant sind.', 409);
  await tx`update tco.pub_beitraege set status = 'ENTWURF', rueckgabe_text = ${kommentar}, rueckgabe_am = now(), rueckgabe_von = ${wer.name},
                  freigegeben_am = null, freigegeben_von = null, freigegeben_user = null where id = ${id}`;
}

/** Freigeben: mit Zeitpunkt in der Zukunft → GEPLANT (der Job veröffentlicht), sonst sofort veröffentlichen (danach separat) */
export async function freigeben(tx: Db, id: number, wer: Wer, jetzt = new Date()): Promise<'GEPLANT' | 'JETZT'> {
  const k = await kopfLesen(tx, id, true);
  if (k.status !== 'ZUR_FREIGABE') throw new BusinessError('Freigeben geht nur bei Beiträgen, die zur Freigabe liegen.', 409);
  const grund = vierAugen(k, wer.id);
  if (grund) throw new BusinessError(grund, 403);
  const b = await beitragLesen(tx, id);
  if (b.fehlt.length) throw new BusinessError(`Freigabe nicht möglich: ${b.fehlt.join(' ')}`);
  const geplant = k.geplant_am && new Date(k.geplant_am) > jetzt;
  await tx`update tco.pub_beitraege set status = ${geplant ? 'GEPLANT' : 'ZUR_FREIGABE'}, freigegeben_am = now(), freigegeben_von = ${wer.name},
                  freigegeben_user = ${wer.id} where id = ${id}`;
  return geplant ? 'GEPLANT' : 'JETZT';
}

/** Freigegebenen oder veröffentlichten Beitrag wieder bearbeiten: zurück in den Entwurf (die Kanäle behalten ihre Nummern) */
export async function ueberarbeiten(tx: Db, id: number, wer: Wer): Promise<void> {
  const k = await kopfLesen(tx, id, true);
  if (k.status !== 'VEROEFFENTLICHT' && k.status !== 'GEPLANT') throw new BusinessError('Überarbeiten geht nur bei geplanten oder veröffentlichten Beiträgen.', 409);
  await tx`update tco.pub_beitraege set status = 'ENTWURF', freigegeben_am = null, freigegeben_von = null, freigegeben_user = null where id = ${id}`;
  await beruehrt(tx, id, wer);
}

// ---------------------------------------------------------------- Übertragen

const SYSTEM: ChangeContext = { userId: null, username: 'system', action: 'PUB_VEROEFFENTLICHEN' };

export interface Ergebnis { kanal: Kanal; ok: boolean; text: string; link: string | null; hinweis?: string }

/** Kalenderjahr in deutscher Zeit (beim ersten Übertragen: heute) */
export const wpJahr = (jetzt = new Date()) => Number(new Intl.DateTimeFormat('de-DE', { year: 'numeric', timeZone: 'Europe/Berlin' }).format(jetzt));

/**
 * Homepage: Beitrag im Aufbau der dortigen Beiträge (wpInhalt), Kategorien aus der eigenen Auswahl oder der Zuordnung.
 * Ein neuer Beitrag entsteht immer als Entwurf und wird erst danach veröffentlicht – dazwischen schaltet das Portal die Mail
 * an die Abonnenten ab und merkt sich die Nummer, damit ein Fehler unterwegs keinen zweiten Beitrag erzeugt.
 */
async function wordpressSenden(db: Db, id: number): Promise<Ergebnis> {
  const v = await verbindungLesen(V_WORDPRESS);
  const cfg = await cfgLesen(db);
  const b = await beitragLesen(db, id);
  const [kz] = await db`select extern_id, medien, extract(year from veroeffentlicht_am at time zone 'Europe/Berlin')::int as jahr
                          from tco.pub_kanaele where beitrag_id = ${id} and kanal = 'WORDPRESS'`;
  const k = b.kanaele.find((x) => x.kanal === 'WORDPRESS')!;
  const medien: Record<string, WpMedium> = { ...((kz?.medien as Record<string, WpMedium>) ?? {}) };
  const hinweise: string[] = [];
  try {
    const kategorien = await kategorienLesen(v);
    const gewaehlt = k.kategorien?.filter((x) => kategorien.some((y) => y.id === x));
    if (gewaehlt && gewaehlt.length < k.kategorien!.length) hinweise.push('Eine gewählte Kategorie gibt es in WordPress nicht mehr – bitte am Beitrag neu wählen.');
    const categories = gewaehlt ?? kategorienAutomatisch(b.zuordnung, zuordnungGueltig(cfg.wp_zuordnung, kategorien));

    const bilder = [];
    for (const [i, bild] of b.bilder.entries()) {
      const alt = altText(bild.alt, b.titel, i + 1, b.bilder.length);
      if (!medien[bild.id]) {
        const inhalt = await bildInhalt(db, id, bild.id);
        if (!inhalt) continue;
        medien[bild.id] = await medienHochladen(v, inhalt.dateiname, inhalt.mime, inhalt.inhalt, alt);
      } else if (medien[bild.id].alt !== alt) {
        // in der Mediathek nur nachgezogen – im Beitrag steht der Text ohnehin
        await medienAlt(v, medien[bild.id].id, alt).then(() => { medien[bild.id].alt = alt; }).catch(() => undefined);
      }
      bilder.push({ ...medien[bild.id], alt });
    }

    const externId = k.status === 'ZURUECKGENOMMEN' ? null : (kz?.extern_id as string | null) ?? null;
    // was in WordPress steht, gilt: ein dort von Hand veröffentlichter oder auf privat gestellter Beitrag bleibt es
    const ist = externId ? await beitragStand(v, externId).catch(() => ({ status: k.extern_status, tags: [] as number[] })) : { status: null, tags: [] as number[] };
    const entwurfDort = !ist.status || ['draft', 'auto-draft', 'trash'].includes(ist.status);
    // Jahr als Schlagwort für die Jahresseiten der Homepage – Jahr der ersten Übertragung, damit ein Beitrag beim Ändern im Januar nicht ins neue Jahr rutscht
    const sw = await jahrSchlagwort(v, (kz?.jahr as number | null) ?? wpJahr());
    if (sw.hinweis) hinweise.push(sw.hinweis);
    let r = await beitragSenden(v, externId, {
      title: b.titel, content: wpInhalt(b.text, b.link, bilder), ...(entwurfDort ? { status: 'draft' } : {}),
      featured_media: bilder[0]?.id ?? 0, categories, tags: sw.id && !ist.tags.includes(sw.id) ? [...ist.tags, sw.id] : ist.tags,
    });
    if (entwurfDort) {
      if (!externId) await withChange(SYSTEM, (tx) => tx`update tco.pub_kanaele set extern_id = ${String(r.id)}, status = 'OFFEN' where beitrag_id = ${id} and kanal = 'WORDPRESS'`);
      const stumm = await ohneAbonnentenMail(v, r.id).then(() => true, () => false);
      if (cfg.wp_status === 'publish' && stumm) r = await beitragSenden(v, String(r.id), { status: 'publish' });
      else if (!stumm) hinweise.push('Die Mail an die Abonnenten der Homepage (Jetpack) ließ sich nicht abschalten. Der Beitrag ist deshalb nur ein Entwurf – bitte in WordPress veröffentlichen und dort die Mail abwählen.');
    }
    await withChange(SYSTEM, (tx) => tx`
      update tco.pub_kanaele set status = 'OK', extern_id = ${String(r.id)}, extern_link = ${r.link || null}, extern_status = ${r.status},
             medien = ${tx.json(medien as never)}, fehler = null, veroeffentlicht_am = coalesce(veroeffentlicht_am, now()), geaendert_am = now()
       where beitrag_id = ${id} and kanal = 'WORDPRESS'`);
    const text = r.status === 'publish' ? 'auf der Homepage veröffentlicht' : r.status === 'draft' ? 'als Entwurf in WordPress angelegt' : 'in WordPress aktualisiert';
    return { kanal: 'WORDPRESS', ok: true, text, link: r.link || null, ...(hinweise.length ? { hinweis: hinweise.join(' ') } : {}) };
  } catch (e) {
    const text = e instanceof WpFehler ? e.message : `Unerwarteter Fehler: ${(e as Error).message}`;
    await withChange(SYSTEM, (tx) => tx`
      update tco.pub_kanaele set status = 'FEHLER', fehler = ${text}, medien = ${tx.json(medien as never)}, geaendert_am = now()
       where beitrag_id = ${id} and kanal = 'WORDPRESS'`);
    return { kanal: 'WORDPRESS', ok: false, text, link: null };
  }
}

/** Stand, mit dem der Beitrag bei Facebook steht: Bilder (Reihenfolge) und Verknüpfung lassen sich dort nicht nachträglich ändern */
interface FbStand { fotos: Record<string, string>; bilder: number[]; link: string | null }

async function fbFehlerMerken(v: { geheimnis: string | null }, text: string | null) {
  await withChange(SYSTEM, (tx) => tx`
    update tco.pub_cfg set fb_fehler = ${text}, fb_geprueft_am = now(), fb_token_stand = ${fbTokenStand(v as never)} where id = 1`);
}

/**
 * Facebook: neuer Beitrag mit Text und Bildern (bzw. Verknüpfung). Beim erneuten Übertragen wird nur der Text geändert;
 * haben sich Bilder oder Verknüpfung geändert, wird der alte Beitrag gelöscht und neu angelegt (Kommentare gehen dabei verloren).
 */
async function facebookSenden(db: Db, id: number): Promise<Ergebnis> {
  const v = await verbindungLesen(V_FACEBOOK);
  const b = await beitragLesen(db, id);
  const [kz] = await db`select extern_id, medien from tco.pub_kanaele where beitrag_id = ${id} and kanal = 'FACEBOOK'`;
  const k = b.kanaele.find((x) => x.kanal === 'FACEBOOK')!;
  const alt = (kz?.medien ?? {}) as Partial<FbStand>;
  const fotos: Record<string, string> = { ...(alt.fotos ?? {}) };
  const bilder = b.bilder.map((x) => x.id);
  const text = fbText(b, k.text, bilder.length > 0);
  const externId = k.status === 'ZURUECKGENOMMEN' ? null : (kz?.extern_id as string | null) ?? null;
  let rest: string | null = null;
  try {
    let r: { id: string; link: string };
    const gleich = !!externId && JSON.stringify(alt.bilder ?? []) === JSON.stringify(bilder) && (alt.link ?? null) === (b.link ?? null);
    if (externId && gleich) {
      r = await fbBeitragAendern(v, externId, text);
    } else {
      for (const bild of b.bilder) {
        if (fotos[bild.id]) continue;       // schon hochgeladen, aber noch an keinem Beitrag (Fehler beim letzten Versuch)
        const inhalt = await bildInhalt(db, id, bild.id);
        if (inhalt) fotos[bild.id] = await fbBildHochladen(v, inhalt.dateiname, inhalt.mime, inhalt.inhalt);
      }
      r = await fbBeitragAnlegen(v, { text, link: b.link, bilder: bilder.map((x) => fotos[x]).filter(Boolean) });
      // erst wenn der neue Beitrag steht, den alten entfernen – scheitert das, bleibt er bei Facebook und steht als Hinweis am Kanal
      if (externId) {
        await fbBeitragLoeschen(v, externId).catch(() => { rest = 'Der bisherige Beitrag ließ sich bei Facebook nicht löschen – bitte dort von Hand entfernen.'; });
      }
    }
    const stand: FbStand = { fotos: {}, bilder, link: b.link ?? null };
    await withChange(SYSTEM, (tx) => tx`
      update tco.pub_kanaele set status = 'OK', extern_id = ${r.id}, extern_link = ${r.link}, extern_status = 'publish',
             medien = ${tx.json(stand as never)}, fehler = ${rest}, veroeffentlicht_am = coalesce(veroeffentlicht_am, now()), geaendert_am = now()
       where beitrag_id = ${id} and kanal = 'FACEBOOK'`);
    return { kanal: 'FACEBOOK', ok: true, text: `auf Facebook veröffentlicht${rest ? ` (${rest})` : ''}`, link: r.link };
  } catch (e) {
    const text2 = e instanceof FbFehler ? e.message : `Unerwarteter Fehler: ${(e as Error).message}`;
    const stand: FbStand = { fotos, bilder: alt.bilder ?? [], link: alt.link ?? null };
    await withChange(SYSTEM, (tx) => tx`
      update tco.pub_kanaele set status = 'FEHLER', fehler = ${text2}, medien = ${tx.json(stand as never)}, geaendert_am = now()
       where beitrag_id = ${id} and kanal = 'FACEBOOK'`);
    // abgelaufener Zugang: gleich als eigener Hinweis in den Arbeitsvorrat, nicht erst mit der täglichen Prüfung
    if (e instanceof FbFehler && e.token) await fbFehlerMerken(v, text2);
    return { kanal: 'FACEBOOK', ok: false, text: text2, link: null };
  }
}

/** Stand, mit dem der Beitrag auf Instagram steht – Instagram kennt kein Ändern, ein anderer Stand wird neu angelegt */
interface IgStand { bilder: number[]; text: string }

/** Wartezeiten beim Verarbeiten durch Instagram (Tests setzen sie kurz) */
export const igWarten: IgWarten = { ...IG_WARTEN };

/** Öffentliche Adresse eines für Instagram aufbereiteten Bildes (Pfad der Route in ./routes.ts) */
export const IG_BILD_PFAD = '/api/m/tco/veroeffentlichen/ig-bild';

/**
 * Bilder für Instagram aufbereiten (JPEG, zugeschnitten, im Karussell alle im Seitenverhältnis des ersten) und unter je
 * einem nicht erratbaren Schlüssel ablegen, damit Instagram sie über das Internet laden kann.
 */
async function igBilderBereitstellen(db: Db, id: number, bilder: { id: number }[], portal: string): Promise<string[]> {
  await withChange(SYSTEM, (tx) => tx`delete from tco.pub_ig_bilder where beitrag_id = ${id} or gueltig_bis < now()`);
  const urls: string[] = [];
  let ziel: number | undefined;
  for (const bild of bilder) {
    const roh = await bildInhalt(db, id, bild.id);
    if (!roh) continue;
    const fertig = fuerInstagram(roh.inhalt, roh.mime, ziel);
    ziel ??= fertig.verhaeltnis;
    const schluessel = randomBytes(24).toString('hex');
    await withChange(SYSTEM, (tx) => tx`insert into tco.pub_ig_bilder (schluessel, beitrag_id, bild_id, inhalt) values (${schluessel}, ${id}, ${bild.id}, ${fertig.inhalt})`);
    urls.push(`${portal}${IG_BILD_PFAD}/${schluessel}.jpg`);
  }
  return urls;
}

/** Für Instagram aufbereitetes Bild – nur solange gültig und nur für freigegebene Beiträge */
export async function igBildLesen(db: Db, schluessel: string): Promise<Buffer | null> {
  const [r] = await db`select i.inhalt from tco.pub_ig_bilder i join tco.pub_beitraege b on b.id = i.beitrag_id
                        where i.schluessel = ${schluessel} and i.gueltig_bis > now() and b.freigegeben_am is not null`;
  return r ? Buffer.from(r.inhalt as Uint8Array) : null;
}

/**
 * Instagram: neuer Beitrag (ein Bild oder Karussell) mit Bildunterschrift. Instagram lässt sich über die Schnittstelle
 * nicht ändern – steht der Beitrag schon mit demselben Stand dort, passiert nichts; sonst wird er neu angelegt und der alte
 * gelöscht (Likes und Kommentare gehen dabei verloren).
 */
async function instagramSenden(db: Db, id: number): Promise<Ergebnis> {
  const v = await verbindungLesen(V_FACEBOOK);
  const b = await beitragLesen(db, id);
  const [kz] = await db`select extern_id, medien from tco.pub_kanaele where beitrag_id = ${id} and kanal = 'INSTAGRAM'`;
  const k = b.kanaele.find((x) => x.kanal === 'INSTAGRAM')!;
  const alt = (kz?.medien ?? {}) as Partial<IgStand>;
  const text = igText(b, k.text);
  const bilder = b.bilder.map((x) => x.id);
  const externId = k.status === 'ZURUECKGENOMMEN' ? null : (kz?.extern_id as string | null) ?? null;
  if (externId && k.status === 'OK' && JSON.stringify(alt.bilder ?? []) === JSON.stringify(bilder) && alt.text === text) {
    return { kanal: 'INSTAGRAM', ok: true, text: 'auf Instagram unverändert', link: k.extern_link };
  }
  let rest: string | null = null;
  try {
    const portal = await portalUrl();
    if (!portal || !/^https:\/\//i.test(portal)) {
      throw new FbFehler('Instagram lädt die Bilder selbst aus dem Portal – dafür muss unter Administration → Einstellungen die Portal-Adresse (https://…, aus dem Internet erreichbar) eingetragen sein.');
    }
    const urls = await igBilderBereitstellen(db, id, b.bilder, portal);
    const r = await igBeitragAnlegen(v, { text, bilder: urls }, igWarten);
    if (externId) {
      await igBeitragLoeschen(v, externId).catch(() => { rest = 'Der bisherige Beitrag ließ sich bei Instagram nicht löschen – bitte in der Instagram-App entfernen.'; });
    }
    const stand: IgStand = { bilder, text };
    await withChange(SYSTEM, async (tx) => {
      await tx`delete from tco.pub_ig_bilder where beitrag_id = ${id}`;
      await tx`
        update tco.pub_kanaele set status = 'OK', extern_id = ${r.id}, extern_link = ${r.link}, extern_status = 'publish',
               medien = ${tx.json(stand as never)}, fehler = ${rest}, veroeffentlicht_am = coalesce(veroeffentlicht_am, now()), geaendert_am = now()
         where beitrag_id = ${id} and kanal = 'INSTAGRAM'`;
    });
    return { kanal: 'INSTAGRAM', ok: true, text: `auf Instagram veröffentlicht${rest ? ` (${rest})` : ''}`, link: r.link };
  } catch (e) {
    const text2 = e instanceof FbFehler || e instanceof BildFehler ? e.message : `Unerwarteter Fehler: ${(e as Error).message}`;
    await withChange(SYSTEM, (tx) => tx`
      update tco.pub_kanaele set status = 'FEHLER', fehler = ${text2}, geaendert_am = now() where beitrag_id = ${id} and kanal = 'INSTAGRAM'`);
    if (e instanceof FbFehler && e.token) await fbFehlerMerken(v, text2);
    return { kanal: 'INSTAGRAM', ok: false, text: text2, link: null };
  }
}

/** Job: prüft täglich, ob der Facebook-Zugang noch gilt – das Ergebnis steht im Arbeitsvorrat, bis es wieder stimmt */
export async function facebookPruefen(): Promise<{ eingerichtet: boolean; ok: boolean; text: string }> {
  const v = await verbindungLesen(V_FACEBOOK);
  if (!fbEingerichtet(v)) return { eingerichtet: false, ok: true, text: 'Facebook ist nicht eingerichtet.' };
  const r = await fbPruefen(v);
  await fbFehlerMerken(v, r.ok ? null : r.text);
  return { eingerichtet: true, ...r };
}

/**
 * Freigegebenen Beitrag in alle gewählten Kanäle übertragen (neu oder Änderung). Fehler je Kanal stehen am Kanal und im
 * Arbeitsvorrat; der Beitrag gilt als veröffentlicht, sobald die Übertragung gelaufen ist („Erneut übertragen“ holt Fehler nach).
 */
export async function uebertragen(db: Db, id: number, wer: string): Promise<Ergebnis[]> {
  const k = await kopfLesen(db, id);
  if (!k.freigegeben_am) throw new BusinessError('Der Beitrag ist nicht freigegeben.', 409);
  const kanaele = (await kanaeleLesen(db, id)).filter((x) => x.aktiv && KANAELE_FERTIG.includes(x.kanal));
  const out: Ergebnis[] = [];
  for (const x of kanaele) {
    if (x.kanal === 'WORDPRESS') out.push(await wordpressSenden(db, id));
    if (x.kanal === 'FACEBOOK') out.push(await facebookSenden(db, id));
    if (x.kanal === 'INSTAGRAM') out.push(await instagramSenden(db, id));
  }
  await withChange({ ...SYSTEM, username: wer }, (tx) => tx`
    update tco.pub_beitraege set status = 'VEROEFFENTLICHT', veroeffentlicht_am = coalesce(veroeffentlicht_am, now()) where id = ${id}`);
  return out;
}

/** Beitrag aus einem Kanal zurücknehmen (WordPress: Papierkorb, Facebook und Instagram: gelöscht) */
export async function zuruecknehmen(db: Db, id: number, kanal: Kanal, wer: string): Promise<void> {
  const [k] = await db`select extern_id, status from tco.pub_kanaele where beitrag_id = ${id} and kanal = ${kanal}`;
  if (!k?.extern_id || k.status === 'ZURUECKGENOMMEN') throw new BusinessError('Der Beitrag steht in diesem Kanal nicht (mehr).', 409);
  if (!KANAELE_FERTIG.includes(kanal)) throw new BusinessError(`${KANAL_TEXT[kanal]} ist noch nicht angebunden.`);
  try {
    if (kanal === 'FACEBOOK') await fbBeitragLoeschen(await verbindungLesen(V_FACEBOOK), k.extern_id as string);
    else if (kanal === 'INSTAGRAM') await igBeitragLoeschen(await verbindungLesen(V_FACEBOOK), k.extern_id as string);
    else await beitragZuruecknehmen(await verbindungLesen(V_WORDPRESS), k.extern_id as string);
  } catch (e) {
    throw new BusinessError(e instanceof WpFehler || e instanceof FbFehler ? e.message : (e as Error).message, 502);
  }
  await withChange({ ...SYSTEM, username: wer, action: 'PUB_ZURUECKNEHMEN' }, (tx) => tx`
    update tco.pub_kanaele set status = 'ZURUECKGENOMMEN', extern_link = null, extern_status = null, medien = '{}'::jsonb, fehler = null, geaendert_am = now()
     where beitrag_id = ${id} and kanal = ${kanal}`);
}

/** Job: freigegebene Beiträge veröffentlichen, deren Zeitpunkt erreicht ist */
export async function geplanteVeroeffentlichen(db: Db): Promise<{ id: number; titel: string; ergebnisse: Ergebnis[] }[]> {
  const faellig = await db`select id, titel, freigegeben_von from tco.pub_beitraege where status = 'GEPLANT' and (geplant_am is null or geplant_am <= now()) order by geplant_am, id`;
  const out = [];
  for (const f of faellig) out.push({ id: f.id as number, titel: f.titel as string, ergebnisse: await uebertragen(db, f.id as number, (f.freigegeben_von as string) || 'system') });
  return out;
}

// ---------------------------------------------------------------- Vorlagen

export async function ausTerminAnlegen(tx: Db, eventId: number, wer: Wer): Promise<number> {
  const [e] = await tx`select titel, beschreibung, ort, beginn::text as beginn, ganztags from tco.kal_events where id = ${eventId}`;
  if (!e) throw new BusinessError('Diesen Termin gibt es nicht (mehr).', 404);
  const v = ausTermin({ titel: e.titel as string, beschreibung: e.beschreibung as string | null, ort: e.ort as string | null, beginn: e.beginn as string, ganztags: !!e.ganztags });
  return anlegen(tx, { ...v, link: null, geplant_am: null, kanaele: await kanaeleVorgabe(), herkunft: 'TERMIN', herkunft_id: eventId }, wer);
}

export async function ausSpielberichtAnlegen(tx: Db, spieltagId: number, wer: Wer): Promise<number> {
  const [s] = await tx`select t.liga, t.heim, t.gast, t.datum::text as datum, b.daten from tco.sb_spieltage t left join tco.sb_berichte b on b.spieltag_id = t.id where t.id = ${spieltagId}`;
  if (!s) throw new BusinessError('Diesen Spieltag gibt es nicht (mehr).', 404);
  if (!s.daten) throw new BusinessError('Zu diesem Spieltag gibt es noch keinen Spielbericht.', 409);
  const w = berichtWerten(s.daten as SbDaten);
  if (!w.sieger) throw new BusinessError('Der Spielbericht ist noch nicht entschieden – das Ergebnis fehlt.', 409);
  // eigener Verein wie in den Spielberichten: der in den meisten Spieltagen vorkommt
  const teams = await tx`select heim, gast from tco.sb_spieltage`;
  const verein = eigenerVereinAus(teams.flatMap((t) => [t.heim as string, t.gast as string])) ?? '';
  const v = ausSpielergebnis({ liga: s.liga as string, heim: s.heim as string, gast: s.gast as string, datum: s.datum as string, punkte: w.summe.punkte, verein });
  return anlegen(tx, { ...v, link: null, geplant_am: null, kanaele: await kanaeleVorgabe(), herkunft: 'SPIELBERICHT', herkunft_id: spieltagId }, wer);
}

/** Auswahl für die Vorlagen: kommende und kürzliche Termine, entschiedene Spielberichte der letzten 60 Tage */
export async function vorlagenAuswahl(db: Db) {
  const termine = await db`select id, titel, beginn::text as beginn from tco.kal_events
                            where not abgesagt and kategorie <> 'SITZUNG' and beginn between now() - interval '30 days' and now() + interval '180 days'
                            order by beginn limit 200`;
  const spiele = await db`select t.id, t.liga, t.heim, t.gast, t.datum::text as datum from tco.sb_spieltage t join tco.sb_berichte b on b.spieltag_id = t.id
                           where t.datum between current_date - 60 and current_date order by t.datum desc, t.id desc limit 100`;
  return { termine, spiele };
}

// ---------------------------------------------------------------- Arbeitsvorrat

export async function aufgaben(db: Db, o: { freigeben: boolean; edit: boolean; benutzer: string | null }): Promise<Aufgabe[]> {
  const out: Aufgabe[] = [];
  if (o.freigeben) {
    const offen = await db`select id, titel, eingereicht_am::date::text as datum, erstellt_user::text as eu, geaendert_user::text as gu
                             from tco.pub_beitraege where status = 'ZUR_FREIGABE' order by eingereicht_am`;
    // nur, was dieser Benutzer auch freigeben darf (Vier-Augen-Prinzip)
    const meine = offen.filter((b) => !vierAugen({ erstellt_user: b.eu as string | null, geaendert_user: b.gu as string | null }, o.benutzer));
    if (meine.length) {
      out.push({
        key: 'PUB_FREIGABE', bereich: 'Mitglieder', icon: 'paper-plane', state: 'Critical',
        titel: meine.length === 1 ? `Beitrag wartet auf Freigabe: ${meine[0].titel}` : `${meine.length} Beiträge warten auf Freigabe`,
        text: 'Bildrechte und Text prüfen, dann freigeben oder mit Kommentar zurückgeben.', datum: meine[0].datum as string, pfad: `${PUB_SEITE}?filter=freigabe`,
      });
    }
    const fehler = await db`select b.id, b.titel, k.fehler, k.geaendert_am::date::text as datum from tco.pub_kanaele k join tco.pub_beitraege b on b.id = k.beitrag_id
                             where k.aktiv and k.status = 'FEHLER' order by k.geaendert_am`;
    if (fehler.length) {
      out.push({
        key: 'PUB_FEHLER', bereich: 'Mitglieder', icon: 'error', state: 'Negative',
        titel: fehler.length === 1 ? `Beitrag nicht übertragen: ${fehler[0].titel}` : `${fehler.length} Beiträge nicht übertragen`,
        text: `${fehler[0].fehler ?? ''} · In der App „Veröffentlichen“ erneut übertragen.`, datum: fehler[0].datum as string, pfad: `${PUB_SEITE}?filter=fehler`,
      });
    }
    // Facebook-Zugang abgelaufen oder entzogen (tägliche Prüfung bzw. Fehler beim Übertragen) – gilt nur für den geprüften Token
    const [c] = await db`select fb_fehler, fb_geprueft_am::date::text as datum, fb_token_stand from tco.pub_cfg where id = 1`;
    if (c?.fb_fehler) {
      const v = await verbindungLesen(V_FACEBOOK);
      if (fbEingerichtet(v) && fbTokenStand(v) === c.fb_token_stand) {
        out.push({
          key: 'PUB_FACEBOOK', bereich: 'Mitglieder', icon: 'disconnected', state: 'Negative',
          titel: 'Facebook-Zugang erneuern', text: `${c.fb_fehler as string} · Bis dahin lassen sich Beiträge nicht auf Facebook übertragen.`,
          datum: c.datum as string, pfad: PUB_SEITE,
        });
      }
    }
  }
  if (o.edit && o.benutzer) {
    const zurueck = await db`select id, titel, rueckgabe_am::date::text as datum from tco.pub_beitraege
                              where status = 'ENTWURF' and rueckgabe_am is not null and erstellt_user = ${o.benutzer} order by rueckgabe_am`;
    if (zurueck.length) {
      out.push({
        key: 'PUB_ZURUECK', bereich: 'Mitglieder', icon: 'undo', state: 'Information',
        titel: zurueck.length === 1 ? `Beitrag zurückgegeben: ${zurueck[0].titel}` : `${zurueck.length} Beiträge zurückgegeben`,
        text: 'Kommentar der Freigabe lesen, überarbeiten und erneut einreichen.', datum: zurueck[0].datum as string, pfad: `${PUB_SEITE}/${zurueck[0].id}`,
      });
    }
  }
  return out;
}
