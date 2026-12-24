/**
 * Doppel-Check: Doppel der Gegner aus nuLiga laden (Knopf „Doppel laden“ je Gegner; wahlweise ein Nachtlauf für alle), für einen
 * Spieltag lesen und wieder löschen.
 *
 * Gesammelt werden die Spielberichte der Vereine, gegen die unsere Aktiven und Senioren als Nächstes spielen, in derselben
 * Konkurrenz – auch ihre Spiele gegen andere Vereine. Reihenfolge: nächster Gegner zuerst, neueste Spiele zuerst. Je Lauf gibt es eine
 * Obergrenze an Seiten mit kurzer Pause dazwischen; der nächste Lauf macht weiter. Es gibt keine Löschfrist, gelöscht wird von Hand
 * (Entscheidungen Torsten, 25.12.2026).
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { condense } from '../format.js';
import { istEigeneMannschaft } from '../halle/spieltag-anteile.js';
import { holen } from '../kalender/nuliga-abgleich.js';
import { berichtUrl, spielberichtLesen } from '../sport/nuliga-spielbericht.js';
import { eigeneMannschaften, listenLesen } from '../sport/spielbericht.js';
import { MATCHPUNKTE, ergebnisText, matchWerten, vereinUndNummer, type SbDaten } from '../sport/spielbericht-logik.js';
import { nameKey, type DcSpiel, type DcSpieler } from './logik.js';
import { REITER, doppelAusBericht, gruppeLesen, gruppeUrl, gruppenLesen, istGesperrt, konkurrenzKurz, rundeUrl, rundenBis, type Runde } from './nuliga-gruppen.js';

type Holen = typeof holen;
const vereinKlein = (team: string) => condense(vereinUndNummer(team).verein).toLowerCase();
const tagePlus = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// ---------------------------------------------------------------- Spieltage und Rechte

export interface DcSicht { alle: boolean; /** Gruppen, in denen der Benutzer Mannschaftsführer ist */ mfGruppen: number[] }
export interface DcSpieltag {
  id: number; datum: string; uhrzeit: string | null; saison: string; liga: string; mannschaft: string; konkurrenz: string;
  eigene: string; gegner: string; heim: boolean; doppelZahl: 2 | 3;
}

/** Spieltage unserer Aktiven und Senioren, die der Benutzer sehen darf (Mannschaftsführer: eigene Mannschaften) */
export async function dcSpieltage(db: Db, sicht: DcSicht, von: string): Promise<DcSpieltag[]> {
  const [v] = await db`select name from tco.verein where id = 1`;
  const rows = await db`select id, saison, datum::text as datum, left(uhrzeit::text, 5) as uhrzeit, liga, heim, gast, format from tco.sb_spieltage
                         where datum >= ${von} order by datum, uhrzeit nulls last, id`;
  const listen = await listenLesen(db);
  const gruppen = new Map((await db`select lower(konkurrenz) as k, nr, gruppe_id from tco.sb_mannschaften where gruppe_id is not null`)
    .map((r) => [`${r.k}|${r.nr}`, Number(r.gruppe_id)] as const));
  const out: DcSpieltag[] = [];
  for (const r of rows) {
    const [heim, gast, liga, saison] = [r.heim, r.gast, r.liga, r.saison] as string[];
    const eigenHeim = istEigeneMannschaft(heim, v?.name ?? null), eigenGast = istEigeneMannschaft(gast, v?.name ?? null);
    if (eigenHeim === eigenGast) continue;   // fremdes Spiel oder Vereinsduell
    const team = eigenHeim ? heim : gast;
    const [m] = eigeneMannschaften({ saison, liga, heim, gast }, vereinUndNummer(team).verein, listen);
    const konkurrenz = konkurrenzKurz(m.konkurrenz) ?? konkurrenzKurz(liga);
    if (!konkurrenz) continue;               // Jugend
    if (!sicht.alle) {
      const g = [m.konkurrenz, liga].map((k) => gruppen.get(`${k.toLowerCase()}|${m.nr}`)).find((x) => x != null);
      if (g == null || !sicht.mfGruppen.includes(g)) continue;
    }
    out.push({
      id: Number(r.id), datum: r.datum as string, uhrzeit: (r.uhrzeit ?? null) as string | null, saison, liga, mannschaft: `${m.konkurrenz} ${m.nr}`, konkurrenz,
      eigene: team, gegner: eigenHeim ? gast : heim, heim: eigenHeim, doppelZahl: r.format === '4er' ? 2 : 3,
    });
  }
  return out;
}

export async function dcSpieltag(db: Db, id: number, sicht: DcSicht): Promise<DcSpieltag> {
  const [r] = await db`select datum::text as datum from tco.sb_spieltage where id = ${id}`;
  const st = r ? (await dcSpieltage(db, sicht, r.datum as string)).find((x) => x.id === id) : undefined;
  if (!st) throw new BusinessError('Spieltag nicht gefunden oder nicht deine Mannschaft.', 404);
  return st;
}

// ---------------------------------------------------------------- Lesen für die App

export interface DcDaten {
  spieltag: DcSpieltag;
  /** Meldeliste des Gegners; ohne Meldeliste die Spieler aus den gespeicherten Doppeln */
  spieler: DcSpieler[]; meldeliste: boolean;
  /** neueste zuerst, aus Sicht des Gegners */
  spiele: DcSpiel[];
  /** aus dem Spielbericht dieses Spieltags, wenn dort schon Einzel stehen */
  bericht: { anwesend: string[]; punkte: number | null } | null;
  stand: string | null; offen: number; gesperrt: number;
}

export async function dcLesen(db: Db, st: DcSpieltag): Promise<DcDaten> {
  const verein = vereinKlein(st.gegner);
  // Meldeliste des Gegners wie in der App Spielberichte (Saison, Verein, Konkurrenz)
  const [liste] = eigeneMannschaften({ saison: st.saison, liga: st.liga, heim: st.gegner, gast: '' }, vereinUndNummer(st.gegner).verein, await listenLesen(db));
  const melde = liste ? await db`
    select s.rang, s.mannschaft, s.nachname, s.vorname, s.lk::float8 as lk from tco.sb_meldespieler s join tco.sb_meldelisten l on l.id = s.liste_id
     where l.saison = ${st.saison} and lower(l.verein) = ${verein} and lower(l.konkurrenz) = lower(${liste.konkurrenz}) order by s.rang` : [];
  const spieler: DcSpieler[] = melde.map((p) => ({
    key: nameKey(`${p.nachname} ${p.vorname}`), name: p.vorname ? `${p.nachname}, ${p.vorname}` : String(p.nachname),
    rang: p.rang as number, lk: (p.lk ?? null) as number | null, mannschaft: (p.mannschaft ?? null) as number | null,
  }));
  const keys = spieler.map((s) => s.key), bekannt = new Set(keys);

  const rows = await db`
    select b.id, b.datum::text as datum, b.konkurrenz, b.heim, b.gast, b.heim_verein, b.gast_verein, b.doppel, b.einzel_heim, b.einzel_gast,
           d.nr, d.heim as dh, d.gast as dg, d.heim_keys, d.gast_keys, d.sieger, d.saetze
      from tco.dc_begegnungen b join tco.dc_doppel d on d.begegnung_id = b.id
     where b.status = 'geladen' and b.datum < ${st.datum}
       and (b.heim_verein = ${verein} or b.gast_verein = ${verein} or d.heim_keys <@ ${keys}::text[] or d.gast_keys <@ ${keys}::text[])
     order by b.datum desc, b.id, d.nr`;
  const spiele = new Map<string, DcSpiel>();
  const dazu = (id: string, kopf: Omit<DcSpiel, 'id' | 'doppel'>, d: DcSpiel['doppel'][number]) => {
    if (!spiele.has(id)) spiele.set(id, { id, ...kopf, doppel: [] });
    spiele.get(id)!.doppel.push(d);
  };
  const drehen = (t: string) => t.split(' ').map((x) => x.split(':').reverse().join(':')).join(' ');
  const gesehen = new Set<string>();
  for (const r of rows) {
    gesehen.add(`${r.datum}|${[r.heim, r.gast].map((t) => condense(String(t)).toLowerCase()).sort().join('|')}`);
    for (const seite of ['a', 'b'] as const) {
      const k = (seite === 'a' ? r.heim_keys : r.gast_keys) as string[], n = (seite === 'a' ? r.dh : r.dg) as string[];
      // eine Seite zählt, wenn es der gegnerische Verein ist oder beide in dessen Meldeliste stehen (früher anderer Verein, SG)
      if ((seite === 'a' ? r.heim_verein : r.gast_verein) !== verein && !k.every((x) => bekannt.has(x))) continue;
      const e = r.einzel_heim == null ? null : ([r.einzel_heim, r.einzel_gast] as [number, number]);
      dazu(`n${r.id}${seite}`, {
        datum: r.datum as string, konkurrenz: String(r.konkurrenz ?? ''), gegen: String(seite === 'a' ? r.gast : r.heim), doppelZahl: r.doppel === 2 ? 2 : 3,
        einzel: e && (seite === 'a' ? e : [e[1], e[0]]),
      }, { nr: r.nr as number, namen: [n[0], n[1]], keys: [k[0], k[1]], gewonnen: r.sieger ? r.sieger === seite : null, saetze: seite === 'a' ? String(r.saetze) : drehen(String(r.saetze)) });
    }
  }

  // eigene Spielberichte (Portal oder nuLiga) gegen diesen Verein, soweit nicht schon oben
  const eigene = await db`select s.id, s.datum::text as datum, s.liga, s.heim, s.gast, b.daten from tco.sb_spieltage s join tco.sb_berichte b on b.spieltag_id = s.id
                           where s.id <> ${st.id} and s.datum < ${st.datum} and (lower(s.heim) like ${`${verein.replace(/[\\%_]/g, '\\$&')}%`} or lower(s.gast) like ${`${verein.replace(/[\\%_]/g, '\\$&')}%`})`;
  for (const r of eigene) {
    if (gesehen.has(`${r.datum}|${[r.heim, r.gast].map((t) => condense(String(t)).toLowerCase()).sort().join('|')}`)) continue;
    const seite = vereinKlein(String(r.heim)) === verein ? 'a' : vereinKlein(String(r.gast)) === verein ? 'b' : null;
    const kurz = konkurrenzKurz(String(r.liga));
    if (!seite || !kurz) continue;
    const d = r.daten as SbDaten;
    d.doppel.forEach((m, i) => {
      const [x, y] = m[seite], e = matchWerten(m);
      if (!x || !y || m.wertung === 'wo' || e.status !== 'fertig') return;
      dazu(`p${r.id}`, {
        datum: r.datum as string, konkurrenz: kurz, gegen: String(seite === 'a' ? r.gast : r.heim), doppelZahl: d.format === '4er' ? 2 : 3, einzel: einzelStand(d, seite),
      }, { nr: i + 1, namen: [x.name, y.name], keys: [nameKey(x.name), nameKey(y.name)], gewonnen: e.sieger === seite, saetze: seite === 'a' ? ergebnisText(m) : drehen(ergebnisText(m).replace(' Aufg.', '')) });
    });
  }
  const liste2 = [...spiele.values()].sort((a, b) => b.datum.localeCompare(a.datum));

  if (!spieler.length) {
    for (const s of liste2) for (const d of s.doppel) d.keys.forEach((key, i) => {
      if (!bekannt.has(key)) { bekannt.add(key); spieler.push({ key, name: d.namen[i], rang: null, lk: null, mannschaft: null }); }
    });
    spieler.sort((a, b) => a.name.localeCompare(b.name, 'de'));
  }

  // Spielbericht dieses Spieltags: Einzelspieler des Gegners und Stand – nur zur Vorbelegung, er ist nicht nötig
  const [b] = await db`select daten from tco.sb_berichte where spieltag_id = ${st.id}`;
  let bericht: DcDaten['bericht'] = null;
  if (b) {
    const d = b.daten as SbDaten, seite = st.heim ? 'b' : 'a';
    const anwesend = [...new Set([...d.einzel, ...d.doppel].flatMap((m) => m[seite]).flatMap((p) => (p ? [nameKey(p.name)] : [])))].filter((k) => bekannt.has(k));
    if (anwesend.length) bericht = { anwesend, punkte: einzelStand(d, st.heim ? 'a' : 'b')?.[0] ?? null };
  }
  const [z] = await db`
    select max(geladen_am)::text as stand, count(*) filter (where status = 'offen' and meeting is not null)::int as offen, count(*) filter (where status = 'gesperrt')::int as gesperrt
      from tco.dc_begegnungen where (heim_verein = ${verein} or gast_verein = ${verein}) and konkurrenz = ${st.konkurrenz}`;
  return { spieltag: st, spieler, meldeliste: melde.length > 0, spiele: liste2, bericht, stand: (z.stand ?? null) as string | null, offen: z.offen as number, gesperrt: z.gesperrt as number };
}

/** Punkte nach den Einzeln aus Sicht einer Seite; null, solange ein Einzel offen ist */
function einzelStand(d: SbDaten, seite: 'a' | 'b'): [number, number] | null {
  const e = d.einzel.map(matchWerten);
  if (!e.length || e.some((x) => x.status !== 'fertig')) return null;
  const n = e.filter((x) => x.sieger === seite).length;
  return [n * MATCHPUNKTE.einzel, (e.length - n) * MATCHPUNKTE.einzel];
}

// ---------------------------------------------------------------- Sammeln aus nuLiga

export interface AbrufOptionen {
  log?: (t: string, stufe?: 'info' | 'warnung') => void; lade?: Holen; wartenMs?: number;
  /** Obergrenze an nuLiga-Seiten in diesem Lauf */
  maxSeiten?: number;
  /** nur der Gegner dieses Spieltags (Knopf) */
  nur?: DcSpieltag; signal?: AbortSignal;
}
export interface AbrufErgebnis { seiten: number; berichte: number; doppel: number; gesperrt: number; offen: number; fehler: number }

let laeuft = false;

export async function dcAbrufen(db: Db, heute: string, o: AbrufOptionen = {}): Promise<AbrufErgebnis> {
  if (laeuft) throw new BusinessError('Es läuft gerade schon ein Abruf aus nuLiga – bitte kurz warten.', 409);
  laeuft = true;
  try { return await abrufen(db, heute, o); } finally { laeuft = false; }
}

/** Stand des Ladens je Spieltag (Knopf): läuft im Hintergrund, damit ein langer Abruf nicht an der Verbindung hängt */
export interface LadeStand { laeuft: boolean; seiten: number; text: string | null; fehler: string | null }
const laden = new Map<number, LadeStand>();
export const dcLadeStand = (id: number): LadeStand => laden.get(id) ?? { laeuft: false, seiten: 0, text: null, fehler: null };
export function dcLadenStarten(db: Db, heute: string, st: DcSpieltag, warnung: (t: string) => void, o: AbrufOptionen = {}): LadeStand {
  if (laeuft) throw new BusinessError('Es läuft gerade schon ein Abruf aus nuLiga – bitte kurz warten.', 409);
  const s: LadeStand = { laeuft: true, seiten: 0, text: null, fehler: null };
  laden.set(st.id, s);
  const lade = o.lade ?? holen;
  void dcAbrufen(db, heute, { maxSeiten: 200, log: (t, stufe) => { if (stufe === 'warnung') warnung(t); }, ...o, nur: st, lade: (i, u) => { s.seiten++; return lade(i, u); } })
    .then((e) => {
      if (e.fehler && e.fehler >= e.seiten) { s.fehler = 'nuLiga ist gerade nicht erreichbar – bitte später noch einmal versuchen.'; return; }
      s.text = e.offen ? `${abrufText(e)} Tippe noch einmal, um weiterzuladen.` : abrufText(e);
    })
    .catch((err) => { s.fehler = (err as Error).message; })
    .finally(() => { s.laeuft = false; });
  return s;
}

/**
 * Geladene Doppel löschen: die eines Gegners (Verein und Konkurrenz) oder alle. Mannschaftspaarungen ohne Personen bleiben beim
 * einzelnen Gegner stehen, die Berichte gelten wieder als offen – „Doppel laden“ holt, was nuLiga dann noch zeigt.
 */
export async function dcLoeschen(tx: Db, st: DcSpieltag | null): Promise<string> {
  if (laeuft) throw new BusinessError('Es läuft gerade ein Abruf aus nuLiga – bitte danach löschen.', 409);
  if (!st) {
    const [n] = await tx`select count(*)::int as n from tco.dc_doppel`;
    await tx`delete from tco.dc_runden`;
    return `Alle geladenen Doppel gelöscht (${n.n}).`;
  }
  const v = vereinKlein(st.gegner);
  const weg = await tx`delete from tco.dc_doppel d using tco.dc_begegnungen b where b.id = d.begegnung_id and b.konkurrenz = ${st.konkurrenz} and ${v} in (b.heim_verein, b.gast_verein) returning d.nr`;
  await tx`update tco.dc_begegnungen set status = 'offen', versuche = 0, geladen_am = null, doppel = null, einzel_heim = null, einzel_gast = null
            where konkurrenz = ${st.konkurrenz} and ${v} in (heim_verein, gast_verein)`;
  return `${weg.length} Doppel von ${vereinUndNummer(st.gegner).verein} gelöscht.`;
}

async function abrufen(db: Db, heute: string, { log = () => {}, lade = holen, wartenMs = 300, maxSeiten = 600, nur, signal }: AbrufOptionen): Promise<AbrufErgebnis> {
  const e: AbrufErgebnis = { seiten: 0, berichte: 0, doppel: 0, gesperrt: 0, offen: 0, fehler: 0 };
  // Gegner der kommenden Spiele (nächster zuerst); in der Pause die der letzten Runde
  const gegner = new Map<string, { verein: string; konkurrenz: string; rang: number }>();
  const alle = { alle: true, mfGruppen: [] };
  const tage = nur ? [nur] : await dcSpieltage(db, alle, heute);
  const quelle = tage.length ? tage : (await dcSpieltage(db, alle, tagePlus(heute, -200))).reverse();
  for (const s of quelle) {
    const k = `${vereinKlein(s.gegner)}|${s.konkurrenz}`;
    if (!gegner.has(k)) gegner.set(k, { verein: vereinKlein(s.gegner), konkurrenz: s.konkurrenz, rang: gegner.size });
  }
  if (!gegner.size) { log('Keine Spieltage der Aktiven und Senioren im Portal – nichts zu laden.'); return e; }
  log(`${gegner.size} Gegner (Verein und Konkurrenz)`);

  const weiter = () => e.seiten < maxSeiten && !signal?.aborted;
  const seite = async (url: string) => {
    if (e.seiten) await new Promise((r) => setTimeout(r, wartenMs));
    e.seiten++;
    return lade(undefined, url);
  };
  const fehlschlag = (was: string, err: unknown) => { e.fehler++; log(`${was}: ${(err as Error).message}`, 'warnung'); };

  // 1. Runden und ihre Gruppen (je Reihe rückwärts, bis nuLiga eine Runde sperrt)
  const runden = rundenBis(heute);
  const vereine = [...gegner.values()].map((g) => g.verein), konk = [...gegner.values()].map((g) => g.konkurrenz);
  const zu = new Set<string>();
  for (const r of runden) {
    if (!weiter()) break;
    if (zu.has(r.reihe)) continue;
    const status = await rundeLesen(db, r, heute, [...new Set(konk)], seite, weiter, log, fehlschlag);
    if (status === 'gesperrt') { zu.add(r.reihe); log(`${r.name}: in nuLiga nur nach Anmeldung einsehbar – ältere Spielzeiten werden nicht gelesen.`); }
  }

  // 2. Gruppen laufender Runden mit unseren Gegnern neu lesen (neue Ergebnisse)
  const laufend = runden.filter((r) => heute <= tagePlus(r.bis, 30)).map((r) => r.name);
  const neu = await db`
    select distinct g.runde, g.gruppe from tco.dc_gruppen g join tco.dc_begegnungen b on b.runde = g.runde and b.gruppe = g.gruppe
      join unnest(${vereine}::text[], ${konk}::text[]) as u(v, k) on u.k = b.konkurrenz and u.v in (b.heim_verein, b.gast_verein)
     where g.runde = any(${laufend}::text[]) and g.gelesen_am < now() - interval '10 minutes'`;
  for (const g of neu) {
    if (!weiter()) break;
    try { await gruppeUebernehmen(db, g.runde as string, g.gruppe as string, await seite(gruppeUrl(g.runde as string, g.gruppe as string))); }
    catch (err) { fehlschlag(`Gruppe ${g.runde} ${g.gruppe}`, err); }
  }

  // 3. Spielberichte: noch nicht geladene, dazu Korrekturen der letzten zehn Tage
  const faellig = await db`
    select x.id, x.meeting, x.datum::text as datum, x.heim, x.gast from (
      select b.*, min(u.r) as r from tco.dc_begegnungen b
        join unnest(${vereine}::text[], ${konk}::text[], ${[...gegner.values()].map((g) => g.rang)}::int[]) as u(v, k, r) on u.k = b.konkurrenz and u.v in (b.heim_verein, b.gast_verein)
       where b.meeting is not null and b.datum <= ${heute}
         and (b.status = 'offen' or (b.status = 'geladen' and b.datum >= ${tagePlus(heute, -10)} and b.geladen_am < now() - interval '20 hours'))
       group by b.id) x
     order by x.r, x.datum desc, x.id`;
  for (const b of faellig) {
    if (!weiter()) { e.offen++; continue; }
    try {
      const html = await seite(berichtUrl(b.meeting as string));
      const nu = spielberichtLesen(html);
      if (!nu) {
        const zu = istGesperrt(html);
        if (zu) e.gesperrt++;
        await db`update tco.dc_begegnungen set versuche = versuche + 1, status = case when ${zu} then 'gesperrt' when versuche >= 2 and status = 'offen' then 'leer' else status end where id = ${b.id}`;
        continue;
      }
      const d = doppelAusBericht(nu);
      // eine Anweisung: Kopf und Doppel gehören zusammen
      await db`
        with weg as (delete from tco.dc_doppel where begegnung_id = ${b.id} and nr <> all(${d.doppel.map((x) => x.nr)}::int[])),
             kopf as (update tco.dc_begegnungen set status = 'geladen', geladen_am = now(), doppel = ${d.doppelZahl}, einzel_heim = ${d.einzel?.[0] ?? null}, einzel_gast = ${d.einzel?.[1] ?? null} where id = ${b.id})
        insert into tco.dc_doppel (begegnung_id, nr, heim, gast, heim_keys, gast_keys, sieger, saetze)
        select ${b.id}, x.nr, x.heim, x.gast, x.heim_keys, x.gast_keys, x.sieger, x.saetze
          from jsonb_to_recordset(${db.json(d.doppel as never)}::jsonb) as x(nr int, heim text[], gast text[], heim_keys text[], gast_keys text[], sieger text, saetze text)
        on conflict (begegnung_id, nr) do update set heim = excluded.heim, gast = excluded.gast, heim_keys = excluded.heim_keys, gast_keys = excluded.gast_keys,
          sieger = excluded.sieger, saetze = excluded.saetze`;
      e.berichte++; e.doppel += d.doppel.length;
    } catch (err) { fehlschlag(`Spielbericht ${b.heim} – ${b.gast} (${b.datum})`, err); }
  }
  return e;
}

/** Gruppen einer Runde lesen, nur die gefragten Konkurrenzen; abgeschlossene Runden nur einmal, laufende wöchentlich nach neuen Gruppen (Platzierungsspiele) */
async function rundeLesen(
  db: Db, r: Runde, heute: string, konkurrenzen: string[], seite: (url: string) => Promise<string>, weiter: () => boolean, log: (t: string) => void, fehlschlag: (was: string, err: unknown) => void,
): Promise<'gelesen' | 'gesperrt' | 'leer'> {
  const [da] = await db`select status, gelesen_am::date::text as am, gelesen_am < now() - interval '7 days' as alt, gelesen_am < now() - interval '30 days' as sehr_alt from tco.dc_runden where runde = ${r.name}`;
  if (da?.status === 'gesperrt' && !da.sehr_alt) return 'gesperrt';
  const uebersicht = !da || (da.status === 'gelesen' ? da.alt && (da.am as string) <= tagePlus(r.bis, 30) : da.sehr_alt);
  if (uebersicht) {
    const gruppen = new Map<string, string | null>();
    try { for (const t of REITER) for (const g of gruppenLesen(await seite(rundeUrl(r.name, t)), r.name)) if (!gruppen.get(g.gruppe)) gruppen.set(g.gruppe, g.konkurrenz); }
    catch (err) { fehlschlag(r.name, err); return 'leer'; }   // nichts vermerken: der nächste Lauf versucht es wieder
    await db`insert into tco.dc_runden (runde, status) values (${r.name}, ${gruppen.size ? 'gelesen' : 'leer'}) on conflict (runde) do update set status = excluded.status, gelesen_am = now()`;
    if (gruppen.size) {
      await db`insert into tco.dc_gruppen (runde, gruppe, konkurrenz) select ${r.name}, u.g, nullif(u.k, '')
                 from unnest(${[...gruppen.keys()]}::text[], ${[...gruppen.values()].map((k) => k ?? '')}::text[]) as u(g, k) on conflict do nothing`;
    }
    log(`${r.name}: ${gruppen.size} Gruppen`);
  }
  for (const g of await db`select gruppe from tco.dc_gruppen where runde = ${r.name} and gelesen_am is null
                            and (konkurrenz is null or konkurrenz = any(${konkurrenzen}::text[])) order by gruppe`) {
    if (!weiter()) break;
    try {
      const gesperrt = await gruppeUebernehmen(db, r.name, g.gruppe as string, await seite(gruppeUrl(r.name, g.gruppe as string)));
      if (gesperrt) {
        await db`update tco.dc_runden set status = 'gesperrt', gelesen_am = now() where runde = ${r.name}`;
        return 'gesperrt';
      }
    } catch (err) { fehlschlag(`${r.name}, Gruppe ${g.gruppe}`, err); }
  }
  return 'gelesen';
}

/** Begegnungen einer Gruppe übernehmen; true = nuLiga sperrt die Spielberichte dieser Runde */
async function gruppeUebernehmen(db: Db, runde: string, gruppe: string, html: string): Promise<boolean> {
  const g = gruppeLesen(html, runde);
  if (g.gesperrt) return true;
  if (!g.titel) throw new Error('Seite nicht lesbar');
  const zeilen = [...new Map((g.konkurrenz ? g.begegnungen : []).filter((b) => b.heim && b.gast).map((b) => [`${b.heim}|${b.gast}`, b])).values()].map((b) => ({
    datum: b.datum, heim: condense(b.heim), gast: condense(b.gast), heim_verein: vereinKlein(b.heim), gast_verein: vereinKlein(b.gast), meeting: b.meeting ?? null,
  }));
  if (zeilen.length) {
    await db`
      insert into tco.dc_begegnungen (runde, gruppe, konkurrenz, datum, heim, gast, heim_verein, gast_verein, meeting)
      select ${runde}, ${gruppe}, ${g.konkurrenz}, x.datum, x.heim, x.gast, x.heim_verein, x.gast_verein, x.meeting
        from jsonb_to_recordset(${db.json(zeilen as never)}::jsonb) as x(datum date, heim text, gast text, heim_verein text, gast_verein text, meeting text)
      on conflict (runde, gruppe, heim, gast) do update set datum = excluded.datum, konkurrenz = excluded.konkurrenz, meeting = coalesce(excluded.meeting, tco.dc_begegnungen.meeting)`;
  }
  await db`update tco.dc_gruppen set titel = ${g.titel}, konkurrenz = ${g.konkurrenz}, gelesen_am = now() where runde = ${runde} and gruppe = ${gruppe}`;
  return false;
}

export function abrufText(e: AbrufErgebnis): string {
  return `${e.berichte} Spielbericht(e) mit ${e.doppel} Doppeln geladen (${e.seiten} nuLiga-Seiten)`
    + `${e.gesperrt ? `, ${e.gesperrt} in nuLiga gesperrt` : ''}${e.offen ? `, ${e.offen} noch offen` : ''}${e.fehler ? `, ${e.fehler} Fehler (siehe Protokoll)` : ''}.`;
}
