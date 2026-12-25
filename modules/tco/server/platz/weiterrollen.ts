import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { addTage } from '../format.js';
import { istJugendtraining } from '../jt/pruefung.js';
import { trainerLesen } from '../jt/logik.js';
import { festeLesen, wiederkehrend, type FesteBelegung } from './belegungen.js';
import { isoWochentag, jetzt, plaetzeLesen } from './logik.js';
import { planerSaison, trainingSpeichern, type PlanerArt, type PlanerSaison } from './planer.js';
import { serieBuchen, termineBerechnen, verfuegbarkeit, type Rhythmus } from './serie.js';

/**
 * Ins Folgejahr weiterrollen (Wochenplan): Trainings und Serien einer Saison in die gleiche Saison ein Jahr später.
 *  - Trainings werden Entwürfe über die ganze neue Saison (Stand am Ende der alten Saison, samt Trainern).
 *  - Serien der Mannschaften und des Vereins werden gleich gebucht: gleicher Wochentag, gleiche Uhrzeit, gleicher Platz;
 *    belegte Termine bleiben aus. Mitglieder-Abos laufen weiter über die Abo-Saison (Bestätigung, Warteliste) und fehlen hier.
 * Was es im Zielzeitraum schon gibt, wird nicht doppelt angelegt.
 */
interface TrainingZeile { schluessel: string; name: string; zeiten: { wochentage: string; zeit_von: string; zeit_bis: string }[] }
export interface SerieZiel { ab: string; bis: string; rhythmus: Rhythmus }

/** Termine einer Serie auf das nächste Jahr legen: Rhythmus aus den Abständen, gleicher Wochentag; null = kein Termin mehr übrig */
export function serieVerschieben(termine: string[], ziel: { von: string; bis: string }, heute: string): SerieZiel | null {
  const abstand = Math.min(...termine.slice(1).map((d, i) => Math.round((Date.parse(d) - Date.parse(termine[i])) / 86_400_000)));
  const rhythmus: Rhythmus = abstand <= 7 ? 'WOECHENTLICH' : abstand <= 21 ? 'ZWEIWOECHENTLICH' : 'MONATLICH';
  const erster = termine[0], letzter = termine[termine.length - 1];
  const kappen = (d: string) => (d < ziel.bis ? d : ziel.bis);
  let ab: string, bis: string;
  if (rhythmus === 'MONATLICH') {
    // „jeden 2. Montag“ bleibt der 2. Montag, der 5. zählt als letzter – darum im gleichen Monat des nächsten Jahres suchen
    const monat = `${Number(erster.slice(0, 4)) + 1}${erster.slice(4, 7)}`;
    const tage = Array.from({ length: 31 }, (_, i) => `${monat}-${String(i + 1).padStart(2, '0')}`)
      .filter((d) => !Number.isNaN(Date.parse(d)) && new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10) === d && isoWochentag(d) === isoWochentag(erster));
    ab = tage[Math.min(Math.ceil(Number(erster.slice(8)) / 7), tage.length) - 1];
    bis = kappen(addTage(letzter, 371));
    const ab0 = ab > heute && ab >= ziel.von ? ab : termineBerechnen(ab, ziel.bis, rhythmus).find((d) => d > heute && d >= ziel.von);
    if (!ab0) return null;
    ab = ab0;
  } else {
    const schritt = rhythmus === 'WOECHENTLICH' ? 7 : 14;
    ab = addTage(erster, 364); bis = kappen(addTage(letzter, 364));
    while (ab < ziel.von || ab <= heute) ab = addTage(ab, schritt);
  }
  return bis < ab ? null : { ab, bis, rhythmus };
}

async function kandidaten(db: Db, key: string, art: PlanerArt) {
  const ziel = planerSaison(key);
  const alt = planerSaison(`${key[0]}${Number(key.slice(1)) - 1}`);
  const plaetze = (await plaetzeLesen(db, true)).filter((p) => p.art === art);
  const ids = plaetze.map((p) => p.id);
  const passend = (f: FesteBelegung) => wiederkehrend(f) && ['TRAINING', 'SCHNUPPER'].includes(f.art) && (!f.plaetze.length || f.plaetze.some((p) => ids.includes(p)));
  const quelle = (await festeLesen(db, alt.von, alt.bis, true)).filter(passend);
  const schon = (await festeLesen(db, ziel.von, ziel.bis)).filter((f) => passend(f) && (f.aktiv || f.entwurf));
  const gleich = (a: FesteBelegung, b: FesteBelegung) => a.wochentage === b.wochentage && a.zeit_von === b.zeit_von && a.zeit_bis === b.zeit_bis && a.plaetze.join() === b.plaetze.join() && a.gruppe === b.gruppe;
  const gruppen = new Map<string, FesteBelegung[]>();
  for (const f of quelle) { const k = f.training_id ? `t${f.training_id}` : `b${f.id}`; gruppen.set(k, [...(gruppen.get(k) ?? []), f]); }
  const trainings = new Map<string, FesteBelegung[]>();
  for (const [k, g] of gruppen) {
    // Zeiträume, die schon während der alten Saison endeten, gelten nicht mehr
    const letzter = g.map((f) => f.datum_bis).sort().pop()!;
    const neu = g.filter((f) => f.datum_bis >= addTage(letzter, -14) && f.datum_bis < ziel.von && !schon.some((s) => gleich(s, f)));
    if (neu.length) trainings.set(k, neu);
  }
  // laufen ohnehin in die neue Saison hinein – mit Enddatum, falls es vor deren Ende liegt
  const laufen = quelle.filter((f) => f.datum_bis >= ziel.von);
  return { ziel, alt, plaetze, trainings, laufen };
}

/** Serien ohne Rechnung (Mannschaft, Verein) der alten Saison, je Abo-Nummer mit dem häufigsten Tag, Platz und Zeit */
async function serienLesen(db: Db, alt: PlanerSaison, ziel: PlanerSaison, plaetze: { id: number; name: string; aliase?: string | null }[]) {
  const platzId = new Map(plaetze.flatMap((p) => [p.name, ...String(p.aliase ?? '').split(',')].map((n) => [n.trim().toUpperCase(), p.id] as const)).filter(([n]) => n));
  const lesen = (s: PlanerSaison) => db`
    select b.bid, b.datum::text as datum, b.kunde, b.gruppe_id, g.name as gruppe, coalesce(g.aktiv, true) as aktiv, b.text, upper(trim(b.platz)) as platz,
           to_char(b.time_start, 'HH24:MI') as von, to_char(b.time_ende, 'HH24:MI') as bis
      from tco.bookings b left join tco.kal_gruppen g on g.id = b.gruppe_id
     where b.status = '3' and b.datum between ${s.von} and ${s.bis} and b.time_start is not null and b.time_ende is not null
       and upper(trim(coalesce(b.platz, ''))) = any(${[...platzId.keys()]})
       and (b.gruppe_id is not null or (b.assigned = 'X' and coalesce(b.preis, 0) = 0 and b.benutzer_id is null))
     order by b.bid, b.datum`;
  const muster = (r: Record<string, unknown>) => `${isoWochentag(r.datum as string)}|${platzId.get(r.platz as string)}|${r.von}|${r.bis}`;
  const vorhanden = new Set((await lesen(ziel)).map((r) => `${r.gruppe_id ?? r.kunde}|${muster(r)}`));
  const jeBid = new Map<string, Awaited<ReturnType<typeof lesen>>[number][]>();
  for (const r of await lesen(alt)) if (!istJugendtraining(r.kunde)) jeBid.set(r.bid, [...(jeBid.get(r.bid) ?? []), r]);
  return [...jeBid].flatMap(([bid, l]) => {
    const zahl = new Map<string, number>();
    for (const r of l) zahl.set(muster(r), (zahl.get(muster(r)) ?? 0) + 1);
    const m = [...zahl].sort((a, b) => b[1] - a[1])[0][0];
    const t = l.filter((r) => muster(r) === m);
    if (t.length < 2) return [];
    const r = t[t.length - 1];
    return [{
      bid, kunde: (r.gruppe ?? r.kunde) as string, gruppe_id: r.gruppe_id === null ? null : Number(r.gruppe_id), aktiv: r.aktiv as boolean, text: r.text as string | null,
      platzId: platzId.get(r.platz)!, wochentag: isoWochentag(r.datum), von: r.von as string, bis: (r.bis === '00:00' ? '24:00' : r.bis) as string,
      termine: t.map((x) => x.datum as string), schon: vorhanden.has(`${r.gruppe_id ?? r.kunde}|${m}`),
    }];
  });
}

export async function weiterrollenVorschau(db: Db, key: string, art: PlanerArt, o: { ferienAuslassen: boolean; mitSerien: boolean }) {
  const { ziel, alt, plaetze, trainings, laufen } = await kandidaten(db, key, art);
  const zeile = (schluessel: string, g: FesteBelegung[]): TrainingZeile => ({
    schluessel, name: g[0].gruppe || g[0].bezeichnung, zeiten: g.map((f) => ({ wochentage: f.wochentage, zeit_von: f.zeit_von, zeit_bis: f.zeit_bis })),
  });
  const serien = [];
  for (const s of o.mitSerien ? await serienLesen(db, alt, ziel, plaetze) : []) {
    const z = s.schon || !s.aktiv ? null : serieVerschieben(s.termine, ziel, jetzt().datum);
    const kopf = { bid: s.bid, kunde: s.kunde, platz: plaetze.find((p) => p.id === s.platzId)!.name, wochentag: s.wochentag, von: s.von, bis: s.bis };
    if (!z) { serien.push({ ...kopf, grund: s.schon ? 'steht schon in der neuen Saison' : !s.aktiv ? 'Gruppe ist nicht mehr aktiv' : 'kein Termin mehr übrig', ab: null, letzter: null, termine: 0, belegt: [] }); continue; }
    const v = await verfuegbarkeit(db, { ab: z.ab, bis_datum: z.bis, von: s.von, bis: s.bis, rhythmus: z.rhythmus, anzahl: 1, plaetze: [s.platzId], ferien_auslassen: o.ferienAuslassen })
      .catch((e) => { if (e instanceof BusinessError) return e.message; throw e; });
    if (typeof v === 'string') { serien.push({ ...kopf, grund: v, ab: null, letzter: null, termine: 0, belegt: [] }); continue; }
    const t = v.plaetze[0].termine;
    const frei = v.termine.filter((_, i) => !t[i]);
    serien.push({
      ...kopf, grund: frei.length ? null : 'kein Termin frei', ab: frei[0]?.datum ?? null, letzter: frei[frei.length - 1]?.datum ?? null, termine: frei.length,
      belegt: v.termine.flatMap((x, i) => (t[i] ? [{ datum: x.datum, grund: t[i] as string }] : [])),
    });
  }
  return {
    von: alt, nach: ziel, trainings: [...trainings].map(([k, g]) => zeile(k, g)),
    laufen: laufen.map((f) => ({ ...zeile(`b${f.id}`, [f]), bis: f.datum_bis, luecke: f.datum_bis < ziel.bis })), serien, darfSerien: o.mitSerien,
  };
}

export async function weiterrollen(tx: Db, key: string, art: PlanerArt, e: { trainings: string[]; serien: string[]; ferien_auslassen: boolean }): Promise<string> {
  if (!e.trainings.length && !e.serien.length) throw new BusinessError('Bitte mindestens ein Training oder eine Serie wählen.');
  const { ziel, alt, plaetze, trainings } = await kandidaten(tx, key, art);
  const veraltet = 'Die Auswahl passt nicht mehr zum Plan – bitte die Vorschau neu öffnen.';
  const aktiv = new Set((await trainerLesen(tx)).map((t) => t.adrnr));
  for (const k of new Set(e.trainings)) {
    const g = trainings.get(k);
    if (!g) throw new BusinessError(veraltet);
    await trainingSpeichern(tx, {
      ids: [], bezeichnung: g[0].bezeichnung, art: g[0].art, gruppe: g[0].gruppe, hinweis: g[0].hinweis, ferien_frei: g[0].ferien_frei, status: 'ENTWURF',
      zeitraeume: g.map((f) => ({
        datum_von: ziel.von, datum_bis: ziel.bis, wochentage: f.wochentage, zeit_von: f.zeit_von, zeit_bis: f.zeit_bis, plaetze: f.plaetze,
        // nur wer am Ende noch eingeteilt war und weiter Trainer ist
        trainer: f.trainer.filter((t) => aktiv.has(t.adrnr) && (t.datum_bis ?? f.datum_bis) >= addTage(f.datum_bis, -14)).map((t) => ({ ...t, datum_von: null, datum_bis: null })),
      })),
    });
  }
  let termine = 0;
  const serien = e.serien.length ? await serienLesen(tx, alt, ziel, plaetze) : [];
  for (const bid of new Set(e.serien)) {
    const s = serien.find((x) => x.bid === bid && !x.schon);
    const z = s && serieVerschieben(s.termine, ziel, jetzt().datum);
    if (!s || !z) throw new BusinessError(veraltet);
    const r = await serieBuchen(tx, {
      ab: z.ab, bis_datum: z.bis, von: s.von, bis: s.bis, rhythmus: z.rhythmus, anzahl: 1, plaetze: [s.platzId], ferien_auslassen: e.ferien_auslassen,
      gruppe_id: s.gruppe_id, intern: s.gruppe_id === null ? s.kunde : null, text: s.text, ueberspringen: true,
    });
    termine += (await tx`select count(*)::int as n from tco.bookings where bid = any(${r.bids})`)[0].n;
  }
  const teile = [
    ...(e.trainings.length ? [`${new Set(e.trainings).size} Training(s) als Entwurf angelegt`] : []),
    ...(e.serien.length ? [`${new Set(e.serien).size} Serie(n) mit ${termine} Terminen gebucht`] : []),
  ];
  return `${ziel.name}: ${teile.join(', ')}.${e.trainings.length ? ' Entwürfe prüfen und dann veröffentlichen.' : ''}`;
}
