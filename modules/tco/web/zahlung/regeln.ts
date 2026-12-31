import type { Vorgang } from '../../server/zahlung/vorgaenge';

/** App „Onlinezahlungen“ – Regeln der Oberfläche ohne React (Test: server/test/tco_zahlung_vorgaenge.test.ts) */
export type Gruppe = 'halle' | 'theke' | 'sonstige';
export const GRUPPE_TEXT: Record<Gruppe, string> = { halle: 'Halle', theke: 'Theke', sonstige: 'Sonstige' };
export type Kachel = 'klaeren' | 'wartet' | 'unterwegs' | 'alle';
export const KACHELN: { key: Kachel; text: string }[] = [
  { key: 'klaeren', text: 'Zu klären' }, { key: 'wartet', text: 'Wartet auf Zahlung' }, { key: 'unterwegs', text: 'Unterwegs zur Bank' }, { key: 'alle', text: 'Alle im Zeitraum' },
];
export type ZeitraumKey = '30' | 'monat' | 'vormonat' | 'jahr' | 'vorjahr' | 'eigen';
export const ZEITRAEUME: { key: ZeitraumKey; text: string }[] = [
  { key: '30', text: 'Letzte 30 Tage' }, { key: 'monat', text: 'Dieser Monat' }, { key: 'vormonat', text: 'Letzter Monat' },
  { key: 'jahr', text: 'Dieses Jahr' }, { key: 'vorjahr', text: 'Letztes Jahr' }, { key: 'eigen', text: 'Eigener Zeitraum' },
];
const iso = (j: number, m: number, t: number) => new Date(Date.UTC(j, m, t)).toISOString().slice(0, 10);

export function zeitraum(key: Exclude<ZeitraumKey, 'eigen'>, heute: string): { von: string; bis: string } {
  const [j, m, t] = heute.split('-').map(Number) as [number, number, number];
  if (key === 'monat') return { von: iso(j, m - 1, 1), bis: heute };
  if (key === 'vormonat') return { von: iso(j, m - 2, 1), bis: iso(j, m - 1, 0) };
  if (key === 'jahr') return { von: `${j}-01-01`, bis: heute };
  if (key === 'vorjahr') return { von: `${j - 1}-01-01`, bis: `${j - 1}-12-31` };
  return { von: iso(j, m - 1, t - 30), bis: heute };
}

const TAG = /^\d{4}-\d{2}-\d{2}$/;
/** Aufrufparameter, auch die der bisherigen App (?tab=vorkasse, ?tab=online&stand=KLAEREN, ?von&bis&abgleich) */
export function linkUebersetzen(p: URLSearchParams): { kachel: Kachel; zeit: ZeitraumKey; eigen: { von: string; bis: string } | null; gruppe: Gruppe | '' } {
  const von = p.get('von') ?? '', bis = p.get('bis') ?? '', g = p.get('gruppe') ?? '', k = p.get('kachel');
  const eigen = TAG.test(von) && TAG.test(bis) ? { von, bis } : null;
  const kachel: Kachel = KACHELN.some((x) => x.key === k) ? k as Kachel
    : p.get('tab') === 'vorkasse' ? 'wartet' : ['OFFEN', 'NUR_SUMUP', 'NUR_PORTAL'].includes(p.get('abgleich') ?? '') ? 'klaeren'
      : eigen || p.get('abgleich') || (p.get('tab') === 'online' && p.get('stand') !== 'KLAEREN') ? 'alle' : 'klaeren';
  return { kachel, zeit: eigen ? 'eigen' : '30', eigen, gruppe: g in GRUPPE_TEXT ? g as Gruppe : '' };
}

const STAND: Partial<Record<Kachel, Vorgang['stand']>> = { klaeren: 'KLAEREN', wartet: 'WARTET', unterwegs: 'UNTERWEGS' };
/** „Alle im Zeitraum“: was bezahlt ist (oder werden sollte und zu klären ist); wartende und nicht bezahlte nur auf Wunsch */
const inKachel = (v: Vorgang, k: Kachel, z: { von: string; bis: string }, auchNicht = false) =>
  (k !== 'alle' ? v.stand === STAND[k] : !!v.tag && v.tag >= z.von && v.tag <= z.bis && (auchNicht || (v.stand !== 'NICHT_BEZAHLT' && v.stand !== 'WARTET')));

export function kachelZahlen(alle: Vorgang[], z: { von: string; bis: string }, gruppe: Gruppe | ''): Record<Kachel, { anzahl: number; betrag: number; seit: string }> {
  const eine = (k: Kachel) => {
    const l = alle.filter((v) => (!gruppe || v.gruppe === gruppe) && inKachel(v, k, z));
    const tage = l.map((v) => v.tag).filter((t): t is string => !!t).sort();
    return { anzahl: l.length, betrag: Math.round(l.filter((v) => !v.doppelt).reduce((s, v) => s + v.betrag, 0) * 100) / 100, seit: tage[0] ?? '' };
  };
  return { klaeren: eine('klaeren'), wartet: eine('wartet'), unterwegs: eine('unterwegs'), alle: eine('alle') };
}

export function filtern(alle: Vorgang[], f: { kachel: Kachel; von: string; bis: string; gruppe: Gruppe | ''; suche: string; auchNicht: boolean }): Vorgang[] {
  const worte = f.suche.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return alle.filter((v) => {
    if (f.gruppe && v.gruppe !== f.gruppe) return false;
    if (!inKachel(v, f.kachel, f, f.auchNicht)) return false;
    if (!worte.length) return true;
    const text = [v.titel, v.info, v.beleg, v.code, v.weg, v.stand_text, v.betrag.toFixed(2).replace('.', ',')].join(' ').toLowerCase();
    return worte.every((w) => text.includes(w));
  });
}

/** Vorbelegte Nachricht an die Person hinter einer Zahlung – im Titel steht der Name vorn („Name · Halle 01.01.2027, 12:00 Uhr“) oder hinten („Theke · Name“, „Erstattung · Name“) */
export function nachrichtZu(vorname: string, titel: string, betrag: string): { betreff: string; text: string } {
  const [vorn = '', ...rest] = titel.split(' · ');
  const wofuer = rest.length && !/^(Theke|Erstattung)$/.test(vorn) ? rest.join(' · ') : vorn;
  return { betreff: `Deine Zahlung: ${wofuer}`, text: `Hallo${vorname.trim() ? ` ${vorname.trim()}` : ''},\n\nes geht um deine Zahlung über ${betrag} (${wofuer}).\n\n` };
}
