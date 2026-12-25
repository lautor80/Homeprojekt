import type { Db } from '../verein.js';
import { runden } from '../format.js';
import { minuten } from '../halle/preis.js';
import { festeLesen, festeTermine, type FesteBelegung } from '../platz/belegungen.js';
import { namenLesen } from './logik.js';
import { istJugendtraining, type PlanTag } from './pruefung.js';

/**
 * Vorgabe für die Stundenprüfung aus dem Trainingsplaner: je Tag die geplanten Stunden jedes eingeteilten Trainers und die
 * Stunden, für die niemand eingeteilt ist. Es zählen veröffentlichte Trainings mit „Jugend…“ im Namen; abgesagte Termine und
 * in den Ferien freigegebene Tage fallen weg.
 */

type Strecke = { von: number; bis: number };
const ende = (z: string) => (z === '24:00' ? 1440 : minuten(z) || 1440);
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** überlappende und aneinanderstoßende Strecken zusammenfassen */
export function vereinigen(l: Strecke[]): Strecke[] {
  const out: Strecke[] = [];
  for (const x of [...l].sort((a, b) => a.von - b.von)) {
    const z = out[out.length - 1];
    if (z && x.von <= z.bis) z.bis = Math.max(z.bis, x.bis);
    else out.push({ ...x });
  }
  return out;
}
/** Teil von `s`, den keine Strecke aus `ab` abdeckt */
export const abziehen = (s: Strecke, ab: Strecke[]): Strecke[] =>
  ab.reduce<Strecke[]>((rest, a) => rest.flatMap((r) => (a.bis <= r.von || a.von >= r.bis ? [r]
    : [...(a.von > r.von ? [{ von: r.von, bis: a.von }] : []), ...(a.bis < r.bis ? [{ von: a.bis, bis: r.bis }] : [])])), [s]);
const stunden = (l: Strecke[]) => runden(l.reduce((s, x) => s + x.bis - x.von, 0) / 60);

/** reine Rechnung (ohne Datenbank testbar) */
export function planTage(feste: FesteBelegung[], platzIds: number[], von: string, bis: string, namen: Map<string, string>): Map<string, PlanTag> {
  const je = new Map(feste.map((f) => [f.id, f]));
  const tage = new Map<string, { trainer: Map<string, Strecke[]>; offen: Map<number, Strecke[]> }>();
  for (const t of festeTermine(feste, platzIds, von, bis)) {
    const tag = tage.get(t.datum) ?? { trainer: new Map(), offen: new Map() };
    tage.set(t.datum, tag);
    const eingeteilt: Strecke[] = [];
    for (const e of je.get(t.id)!.trainer) {
      if ((e.datum_von && t.datum < e.datum_von) || (e.datum_bis && t.datum > e.datum_bis)) continue;
      const s = { von: Math.max(t.von, e.zeit_von ? minuten(e.zeit_von) : t.von), bis: Math.min(t.bis, e.zeit_bis ? ende(e.zeit_bis) : t.bis) };
      if (s.bis <= s.von) continue;
      eingeteilt.push(s);
      tag.trainer.set(e.adrnr, [...(tag.trainer.get(e.adrnr) ?? []), s]);
    }
    tag.offen.set(t.platzId, [...(tag.offen.get(t.platzId) ?? []), ...abziehen({ von: t.von, bis: t.bis }, eingeteilt)]);
  }
  const out = new Map<string, PlanTag>();
  for (const [d, t] of tage) {
    // ein Trainer auf zwei Plätzen gleichzeitig bekommt die Zeit nur einmal
    const je = [...t.trainer].map(([adrnr, l]) => [adrnr, vereinigen(l)] as const);
    out.set(d, {
      soll: Object.fromEntries(je.map(([a, l]) => [a, stunden(l)])),
      zeiten: Object.fromEntries(je.map(([a, l]) => [a, l.map((x) => `${hhmm(x.von)}–${hhmm(x.bis)}`).join(', ')])),
      offen: runden([...t.offen.values()].reduce((s, l) => s + stunden(vereinigen(l)), 0)),
      namen: je.map(([a]) => namen.get(a) ?? a),
    });
  }
  return out;
}

export async function planLesen(db: Db, von: string, bis: string, platzIds: number[]): Promise<Map<string, PlanTag>> {
  const feste = (await festeLesen(db, von, bis, true)).filter((f) => istJugendtraining(f.bezeichnung));
  if (!feste.some((f) => f.trainer.length)) return new Map();
  return planTage(feste, platzIds, von, bis, await namenLesen(db, [...new Set(feste.flatMap((f) => f.trainer.map((t) => t.adrnr)))]));
}
