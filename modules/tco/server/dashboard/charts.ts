/**
 * Diagrammdaten der Vereinsübersicht (Port der chart_*-Methoden aus Z2UI5_CL_TCO_REPORTING).
 * Der Server liefert nur Zahlenreihen – gezeichnet wird in der Oberfläche (Chart.tsx).
 */
import type { Db } from '../verein.js';
import { heute, nameSchoen, runden } from '../format.js';
import { freieTage } from '../platz/belegungen.js';

export interface KeyText { key: string; text: string }
/** Linien-/Punktdiagramm: zwei Reihen je Beschriftung */
export interface Point { label: string; val1: number; val2: number }
/** Kombidiagramm: Linie (Bestand) + Balken nach oben (Eintritte) und unten (Austritte, negativ) */
export interface Combo { label: string; val_line: number; bar_pos: number; bar_neg: number }
/** Gruppierte, gestapelte Balken: Gruppe (Monat) → Balken (Jahr) → Segment (Trainer / Buchungsart) */
export interface StackVal { grp: number; bar: string; stack: string; value: number }
export interface Legend { key: string; text: string; kurz?: string; color?: string; hatch?: boolean }
export interface Stacked { groups: string[]; bars: Legend[]; stacks: Legend[]; values: StackVal[]; mainBar: string; title: string; unit: string; emptyText: string }

export const MONATE_KURZ = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
export const HAL_ABO = 'ABO', HAL_EINZEL = 'EINZEL', HAL_EINZEL_PLAN = 'EINZEL_PLAN', HAL_JUGEND = 'JUGEND';
/** Hallenbuchungen auf diesen Kunden sind Jugendtraining (wie die Ausschlussliste der Stammdaten, Vorgabe „JUGENDTRAINING“) */
export const JUGEND_KUNDE = '%JUGENDTRAINING%';
export const JUG_GESAMT = 'GESAMT', JUG_TRAINER = 'TRAINER';

/** Stundenangabe wie conv_hours: ganze Zahl ohne Nachkommastellen, sonst ohne überzählige Nullen (1,50 → 1,5) */
export function stunden(v: number): string {
  const r = runden(v);
  if (Number.isInteger(r)) return r.toLocaleString('de-DE');
  return r.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
}

// ---------------------------------------------------------------- Jahresauswahl (jahre_aufbauen, auswahl_bereinigen, jahre_auswahl, hauptjahr, jahre_text)

/** Jahre absteigend (neuestes oben); das Geschäftsjahr ist immer enthalten */
export function jahreAufbauen(von: number | null, bis: number | null, gj: number): KeyText[] {
  const v = Math.min(von ?? gj, gj), b = Math.max(bis ?? gj, gj);
  const out: KeyText[] = [];
  for (let j = b; j >= v; j--) out.push({ key: String(j), text: String(j) });
  return out;
}

/** Nur angebotene Jahre, keine Doppelten; ohne Auswahl gilt das Geschäftsjahr */
export function auswahlBereinigen(jahre: KeyText[], sel: string[], gj: number): string[] {
  const out: string[] = [];
  for (const s of sel) if (jahre.some((j) => j.key === s) && !out.includes(s)) out.push(s);
  return out.length ? out : [String(gj)];
}

/** Ausgewählte Jahre chronologisch sortiert; ohne Auswahl das Geschäftsjahr */
export function jahreAuswahl(sel: string[], gj: number): number[] {
  const out: number[] = [];
  for (const s of sel) { if (!/^\d{4}$/.test(s)) continue; const j = Number(s); if (!out.includes(j)) out.push(j); }
  if (!out.length) out.push(gj);
  return out.sort((a, b) => a - b);
}

/** Hervorgehobener Balken: das Geschäftsjahr, falls ausgewählt – sonst das jüngste Jahr */
export const hauptjahr = (jahre: number[], gj: number) => (jahre.length && !jahre.includes(gj) ? jahre[jahre.length - 1] : gj);

/** Jahre für den Diagrammtitel: 2026 / 2024, 2026 / 2023 - 2026 (lückenlos ab drei Jahren) */
export function jahreText(jahre: number[]): string {
  if (!jahre.length) return '';
  const von = jahre[0], bis = jahre[jahre.length - 1];
  if (jahre.length >= 3 && bis - von + 1 === jahre.length) return `${von} - ${bis}`;
  return jahre.join(', ');
}

// ---------------------------------------------------------------- Mitglieder

export interface MtgStat { jahr: number; eintritt: number; austritt: number; gesamt: number }

/**
 * Port von ZCL_TCO_MITGLIEDER=>MITGLIEDERANZAHL_ERMITTELN (ohne Altersliste):
 * Anzahl = Mitglieder mit Eintritt abzüglich derer mit Austritt; Statistik je Jahr (Ein-/Austritte, Saldo).
 */
export async function mitgliederStat(db: Db): Promise<{ anzahl: number; stat: MtgStat[] }> {
  const rows = await db`select eintritt::text as eintritt, austritt::text as austritt from tco.mitglieder`;
  const stat = new Map<number, MtgStat>();
  const je = (j: number) => { let s = stat.get(j); if (!s) { s = { jahr: j, eintritt: 0, austritt: 0, gesamt: 0 }; stat.set(j, s); } return s; };
  let anzahl = 0;
  for (const r of rows) {
    if (!r.eintritt) continue;                      // ohne Eintritt (mit oder ohne Austritt) zählt nicht
    anzahl++;
    const e = je(Number(r.eintritt.slice(0, 4))); e.eintritt++; e.gesamt++;
    if (r.austritt) {
      const a = je(Number(r.austritt.slice(0, 4))); a.austritt++; a.gesamt--;
      anzahl--;
    }
  }
  return { anzahl, stat: [...stat.values()].sort((a, b) => a.jahr - b.jahr) };
}

/**
 * Jahre zur Auswahl im Diagramm „Mitgliederentwicklung je Monat“ (absteigend): vom ersten Eintritt bis zum laufenden Jahr,
 * das Geschäftsjahr ist immer dabei. Das Folgejahr wird nur angeboten, wenn dafür schon Eintritte erfasst sind.
 */
export function mtgJahreListe(eintrittsjahre: number[], hj: number, gj: number): KeyText[] {
  const gueltig = eintrittsjahre.filter((j) => Number.isInteger(j) && j >= 1900 && j <= hj + 1);
  const bis = Math.max(gueltig.includes(hj + 1) ? hj + 1 : hj, gj);
  const von = Math.min(hj, gj, ...gueltig);
  const out: KeyText[] = [];
  for (let j = bis; j >= von; j--) out.push({ key: String(j), text: String(j) });
  return out;
}

/** Jahre mit Eintritten aus dem Mitgliederbestand → Auswahlliste (siehe mtgJahreListe) */
export async function mtgJahre(db: Db, hj: number, gj: number): Promise<KeyText[]> {
  const rows = await db`select distinct left(eintritt::text, 4) as j from tco.mitglieder where eintritt is not null`;
  return mtgJahreListe(rows.map((r) => Number(r.j)), hj, gj);
}

/** Mitgliederentwicklung eines Jahres je Monat: Bestand (Linie), Eintritte, Austritte */
export async function chartMtgMonate(db: Db, jahr: number): Promise<Combo[]> {
  const von = `${jahr}-01-01`, bis = `${jahr}-12-31`;
  const rows = await db`select eintritt::text as eintritt, austritt::text as austritt from tco.mitglieder`;
  const ein = new Array<number>(12).fill(0), aus = new Array<number>(12).fill(0);
  let bestand = 0;
  for (const m of rows) {
    if (m.eintritt && m.eintritt < von && (!m.austritt || m.austritt >= von)) bestand++;
    if (m.eintritt && m.eintritt >= von && m.eintritt <= bis) ein[Number(m.eintritt.slice(5, 7)) - 1]++;
    if (m.austritt && m.austritt >= von && m.austritt <= bis) aus[Number(m.austritt.slice(5, 7)) - 1]++;
  }
  const out: Combo[] = [];
  for (let i = 0; i < 12; i++) {
    bestand += ein[i] - aus[i];
    out.push({ label: String(i + 1).padStart(2, '0'), val_line: bestand, bar_pos: ein[i], bar_neg: -aus[i] });
  }
  return out;
}

/**
 * Mitgliederentwicklung der letzten zehn Jahre: Bestand zum Jahresende, Eintritte, Austritte.
 * Sind für das Folgejahr schon Eintritte erfasst, kommt es als elfte Säule dazu.
 */
export async function chartMtgJahre(db: Db): Promise<Combo[]> {
  const { stat } = await mitgliederStat(db);
  const hj = Number(heute().slice(0, 4)), von = hj - 9;
  const bis = stat.some((s) => s.jahr === hj + 1 && s.eintritt > 0) ? hj + 1 : hj;
  // Startbestand: alles, was vor dem Anzeigefenster passiert ist
  let bestand = stat.filter((s) => s.jahr < von).reduce((a, s) => a + s.gesamt, 0);
  const out: Combo[] = [];
  for (let j = von; j <= bis; j++) {
    const s = stat.find((x) => x.jahr === j);
    bestand += s?.gesamt ?? 0;
    out.push({ label: String(j), val_line: bestand, bar_pos: s?.eintritt ?? 0, bar_neg: -(s?.austritt ?? 0) });
  }
  return out;
}

// ---------------------------------------------------------------- Clubhaus

/** Clubheimerträge je Monat: Umsatz VK brutto und Rohertrag (VK - EK - Reinigung - Provision) */
export async function chartClubhaus(db: Db, jahr: number): Promise<Point[]> {
  const mon = await db`select monat, coalesce(sum(vkbrutto), 0)::float8 as vkbrutto, coalesce(sum(ekbrutto), 0)::float8 as ekbrutto,
                              coalesce(sum(reinigung), 0)::float8 as reinigung, coalesce(sum(provision), 0)::float8 as provision
                         from tco.forderungen where jahr = ${jahr} group by monat order by monat`;
  const out: Point[] = [];
  for (let m = 1; m <= 12; m++) {
    const r = mon.find((x) => Number(x.monat) === m);
    out.push({ label: String(m).padStart(2, '0'), val1: r ? runden(r.vkbrutto) : 0, val2: r ? runden(r.vkbrutto - r.ekbrutto - Math.abs(r.reinigung) - Math.abs(r.provision)) : 0 });
  }
  return out;
}

// ---------------------------------------------------------------- Jugend

export interface JugStd { jahr: number; monat: number; trainer: string; stunden: number }

/** Stundenrückmeldungen der Trainer (alle Trainingsarten) je Jahr, Monat und Trainer */
export async function jugendStundenLesen(db: Db, von: string, bis: string): Promise<JugStd[]> {
  const rows = await db`select upper(trim(regexp_replace(coalesce(zalias, ''), '\\s+', ' ', 'g'))) as trainer,
                               extract(year from datum)::int as jahr, extract(month from datum)::int as monat,
                               coalesce(sum(anzahl), 0)::float8 as stunden
                          from tco.jrueckm where datum between ${von} and ${bis} group by 1, 2, 3 order by 2, 3, 1`;
  return rows.map((r) => ({ jahr: r.jahr, monat: r.monat, trainer: r.trainer || 'OHNE ZUORDNUNG', stunden: runden(r.stunden) }));
}

const PALETTE = ['#5899DA', '#E8743B', '#19A979', '#ED4A7B', '#945ECF', '#13A4B4', '#525DF4', '#BF399E', '#6C8893', '#EE6868', '#2F6497'];

/** Trainingsstunden Jugend je Monat: Balken je Jahr, Segmente je Trainer bzw. ein Segment „gesamt“ */
export async function chartJugend(db: Db, jahre: number[], gj: number, ansicht: string): Promise<Stacked> {
  const main = hauptjahr(jahre, gj);
  const gesamt = ansicht === JUG_GESAMT;
  const std = await jugendStundenLesen(db, `${jahre[0]}-01-01`, `${jahre[jahre.length - 1]}-12-31`);
  const values: StackVal[] = [];
  const trainer = new Map<string, { total: number; main: number }>();
  for (const s of std) {
    if (!jahre.includes(s.jahr)) continue;
    const stack = gesamt ? JUG_GESAMT : s.trainer;
    let v = values.find((x) => x.grp === s.monat && x.bar === String(s.jahr) && x.stack === stack);
    if (!v) { v = { grp: s.monat, bar: String(s.jahr), stack, value: 0 }; values.push(v); }
    v.value = runden(v.value + s.stunden);
    let t = trainer.get(stack);
    if (!t) { t = { total: 0, main: 0 }; trainer.set(stack, t); }
    t.total += s.stunden;
    if (s.jahr === main) t.main += s.stunden;
  }
  const bars: Legend[] = jahre.map((j) => {
    const sum = std.filter((s) => s.jahr === j).reduce((a, s) => a + s.stunden, 0);
    return { key: String(j), text: `${j}: ${stunden(sum)} Std`, kurz: `'${String(j).slice(2)}` };
  });
  const mj = jahre.length > 1 ? ` ${main}` : '';
  let stacks: Legend[] = [];
  if (gesamt) {
    const g = trainer.get(JUG_GESAMT);
    if (g) stacks = [{ key: JUG_GESAMT, text: `Trainingsstunden gesamt (${stunden(g.main)} Std${mj})`, color: PALETTE[0] }];
  } else {
    // nach Stunden im hervorgehobenen Jahr absteigend – so bleibt die Farbe je Trainer stabil
    const sorted = [...trainer].sort((a, b) => b[1].main - a[1].main || b[1].total - a[1].total || a[0].localeCompare(b[0]));
    stacks = sorted.map(([k, t], i) => ({ key: k, text: `${nameSchoen(k)} (${stunden(t.main)} Std${mj})`, color: PALETTE[i % PALETTE.length] }));
  }
  const jt = jahreText(jahre);
  return {
    groups: MONATE_KURZ, bars, stacks, values, mainBar: String(main), unit: 'Std',
    title: gesamt ? `Trainingsstunden Jugend ${jt} je Monat` : `Trainingsstunden Jugend ${jt} je Monat und Trainer`,
    emptyText: 'Keine Stundenrückmeldungen der Trainer im gewählten Zeitraum',
  };
}

// ---------------------------------------------------------------- Halle

export interface HalStd { jahr: number; monat: number; art: string; stunden: number }

/**
 * Hallenbuchungen (EP3 und Portal) je Jahr, Monat und Buchungsart in Stunden.
 * Jugendtraining: Buchungen auf den Kunden „Jugendtraining“ (jeder Status außer storniert/entfallen) und feste Belegungen
 * der Art „Training“ auf Hallenplätzen (siehe festeTrainingStunden). Einzelbuchung: Status 1, Status 5 sowie Abos, die über
 * bookings_ch zur Einzelabrechnung gekennzeichnet sind (status_abw = 1). Abo: alle übrigen Buchungen mit Status 3.
 * Storniert (2) / entfallen (4) zählen nicht. Einzelbuchungen nach dem heutigen Tag werden gesondert (zukünftig) ausgewiesen.
 */
export async function halleStundenLesen(db: Db, von: string, bis: string): Promise<HalStd[]> {
  const h = heute();
  const rows = await db`select extract(year from b.datum)::int as jahr, extract(month from b.datum)::int as monat,
                               case when upper(coalesce(b.kunde, '')) like ${JUGEND_KUNDE} then ${HAL_JUGEND}
                                    when b.status = '3' and coalesce(c.status_abw, '') <> '1' then ${HAL_ABO}
                                    when b.datum > ${h}::date then ${HAL_EINZEL_PLAN} else ${HAL_EINZEL} end as art,
                               sum(case when s.sek > 0 then s.sek else 0 end)::float8 / 3600 as stunden
                          from tco.bookings b
                          left join tco.bookings_ch c on c.bid = b.bid
                          cross join lateral (select case when extract(epoch from (b.time_ende - b.time_start)) < 0
                                                          then extract(epoch from (b.time_ende - b.time_start)) + 86400
                                                          else extract(epoch from (b.time_ende - b.time_start)) end as sek) s
                         where b.datum between ${von} and ${bis} and b.status in ('1', '3', '5')
                           and b.time_start is not null and b.time_ende is not null
                         group by 1, 2, 3 order by 1, 2, 3`;
  const out: HalStd[] = rows.filter((r) => Number(r.stunden) > 0).map((r) => ({ jahr: r.jahr, monat: r.monat, art: r.art, stunden: Number(r.stunden) }));
  for (const f of await festeTrainingStunden(db, von, bis)) {
    const x = out.find((o) => o.jahr === f.jahr && o.monat === f.monat && o.art === HAL_JUGEND);
    if (x) x.stunden += f.stunden; else out.push({ ...f, art: HAL_JUGEND });
  }
  return out.map((o) => ({ ...o, stunden: runden(o.stunden) }))
    .sort((a, b) => a.jahr - b.jahr || a.monat - b.monat || a.art.localeCompare(b.art));
}

const isoTag = (d: Date) => d.toISOString().slice(0, 10);
const zeitMin = (t: string, ende: boolean) => { const [hh, mm] = t.split(':').map(Number); return (ende && hh === 0 && mm === 0 ? 24 : hh) * 60 + mm; };

/**
 * Jugendtraining aus den festen Belegungen der Platzverwaltung (Art „Training“, gepflegt oder aus EP3-Events übernommen)
 * je Jahr und Monat in Stunden: je Termin und Hallenplatz die Dauer – leere Platzliste = alle Hallenplätze, Freiplätze
 * zählen nicht, abgesagte Termine (platzbelegung_ausfall) auch nicht. Einmalige Belegungen (von = bis) gelten an ihrem Tag
 * unabhängig von den Wochentagen (#672). Ein aufgegebener Hallenplatz (gültig bis) zählt danach nicht mehr.
 * Jede Platzstunde zählt nur einmal: Zeit, die auf demselben Hallenplatz schon gebucht ist (Status 1/3/5, z. B. die
 * EP3-Buchungen des Benutzers „Jugendtraining“), fällt aus der Belegung heraus – die Buchung zählt bereits in
 * halleStundenLesen. Buchungen ohne bekannten Platz gelten für alle Hallenplätze, Buchungen auf Freiplätzen für keinen.
 */
export async function festeTrainingStunden(db: Db, von: string, bis: string): Promise<{ jahr: number; monat: number; stunden: number }[]> {
  const halle = await db`select id, gueltig_bis::text as gb from tco.plaetze where art = 'HALLE'`;
  if (!halle.length) return [];
  const fest = await db`select id, quelle, ext_id, plaetze, wochentage, ferien_frei, datum_von::text as dv, datum_bis::text as db,
                               to_char(zeit_von, 'HH24:MI') as von, to_char(zeit_bis, 'HH24:MI') as bis
                          from tco.platzbelegungen where aktiv and art = 'TRAINING' and datum_bis >= ${von} and datum_von <= ${bis}`;
  if (!fest.length) return [];
  // gebuchte Zeiten je Tag: Platz-ID (null = unbekannt → alle Hallenplätze); Freiplätze fallen weg
  const platzId = new Map<string, number | 'FREI'>();
  for (const p of await db`select id, art, name, aliase from tco.plaetze`) {
    for (const n of [p.name, ...String(p.aliase ?? '').split(',')]) if (String(n ?? '').trim()) platzId.set(String(n).trim().toUpperCase(), p.art === 'HALLE' ? p.id : 'FREI');
  }
  const gebucht = new Map<string, { platz: number | null; von: number; bis: number }[]>();
  for (const b of await db`select datum::text as datum, upper(trim(coalesce(platz, ''))) as platz,
                                  to_char(time_start, 'HH24:MI') as von, to_char(time_ende, 'HH24:MI') as bis
                             from tco.bookings where datum between ${von} and ${bis} and status in ('1', '3', '5')
                              and time_start is not null and time_ende is not null`) {
    const p = platzId.get(b.platz);
    if (p === 'FREI') continue;
    gebucht.set(b.datum, [...(gebucht.get(b.datum) ?? []), { platz: p ?? null, von: zeitMin(b.von, false), bis: zeitMin(b.bis, true) }]);
  }
  /** Minuten von [a, e) auf Platz p, die an Tag d nicht schon gebucht sind */
  const frei = (d: string, p: number, a: number, e: number) => {
    let st: [number, number][] = [[a, e]];
    for (const g of gebucht.get(d) ?? []) {
      if (g.platz !== null && g.platz !== p) continue;
      st = st.flatMap(([x, y]): [number, number][] => (g.bis <= x || g.von >= y ? [[x, y]]
        : [...(g.von > x ? [[x, g.von] as [number, number]] : []), ...(g.bis < y ? [[g.bis, y] as [number, number]] : [])]));
    }
    return st.reduce((m, [x, y]) => m + y - x, 0);
  };
  const ausfall = new Set((await db`select schluessel, platz_id, datum::text as datum from tco.platzbelegung_ausfall where datum between ${von} and ${bis}`)
    .map((a) => `${a.schluessel}|${a.platz_id}|${a.datum}`));
  // trainingsfreie Tage laut Trainingsplan (nur nötig, wenn eine Belegung in den Ferien freigegeben ist)
  const ferien = fest.some((f) => f.ferien_frei) ? await freieTage(db, von, bis) : new Set<string>();
  const summe = new Map<string, number>();
  for (const f of fest) {
    const dauer = zeitMin(f.bis, true) - zeitMin(f.von, false);
    if (dauer <= 0) continue;
    const k = f.quelle === 'EP3' && f.ext_id ? `EP3:${f.ext_id}` : String(f.id);
    const ziel = f.plaetze?.length ? halle.filter((p) => f.plaetze.includes(p.id)) : halle;
    if (!ziel.length) continue;
    const ab = f.dv > von ? f.dv : von, ende = f.db < bis ? f.db : bis;
    for (let x = new Date(`${ab}T12:00:00Z`); isoTag(x) <= ende; x.setUTCDate(x.getUTCDate() + 1)) {
      const d = isoTag(x);
      if (f.ferien_frei && f.dv !== f.db && ferien.has(d)) continue; // Ferienfreigabe: kein Training, Platz war buchbar
      if (f.dv !== f.db && !String(f.wochentage).includes(String(((x.getUTCDay() + 6) % 7) + 1))) continue;
      for (const p of ziel) {
        if ((p.gb && d > p.gb) || ausfall.has(`${k}|${p.id}|${d}`)) continue;
        const a = zeitMin(f.von, false), e = zeitMin(f.bis, true);
        summe.set(d.slice(0, 7), (summe.get(d.slice(0, 7)) ?? 0) + frei(d, p.id, a, e));
        // auch zwei feste Belegungen auf derselben Zeit zählen nur einmal
        gebucht.set(d, [...(gebucht.get(d) ?? []), { platz: p.id, von: a, bis: e }]);
      }
    }
  }
  return [...summe].map(([m, min]) => ({ jahr: Number(m.slice(0, 4)), monat: Number(m.slice(5, 7)), stunden: min / 60 }));
}

/** Hallenbelegung je Monat: Balken je Jahr, Segmente Abo / Einzelbuchung / Einzelbuchung zukünftig / Jugendtraining */
export async function chartHalle(db: Db, jahre: number[], gj: number): Promise<Stacked> {
  const main = hauptjahr(jahre, gj);
  const std = await halleStundenLesen(db, `${jahre[0]}-01-01`, `${jahre[jahre.length - 1]}-12-31`);
  const values: StackVal[] = std.filter((s) => jahre.includes(s.jahr)).map((s) => ({ grp: s.monat, bar: String(s.jahr), stack: s.art, value: s.stunden }));
  const bars: Legend[] = jahre.map((j) => {
    const sum = std.filter((s) => s.jahr === j).reduce((a, s) => a + s.stunden, 0);
    return { key: String(j), text: `${j}: ${stunden(sum)} Std`, kurz: `'${String(j).slice(2)}` };
  });
  const arten: Legend[] = [
    { key: HAL_ABO, text: 'Abo', color: '#5899DA' },
    { key: HAL_EINZEL, text: 'Einzelbuchung', color: '#E8743B' },
    { key: HAL_EINZEL_PLAN, text: 'Einzelbuchung zukünftig', color: '#E8743B', hatch: true },
    { key: HAL_JUGEND, text: 'Jugendtraining', color: '#19A979' },
  ];
  const mj = jahre.length > 1 ? ` ${main}` : '';
  const stacks: Legend[] = [];
  for (const a of arten) {
    let sum = 0, m = 0;
    for (const v of values) if (v.stack === a.key) { sum += v.value; if (v.bar === String(main)) m += v.value; }
    if (sum === 0) continue;                        // Buchungsarten ohne Stunden nicht in der Legende führen
    stacks.push({ ...a, text: `${a.text} (${stunden(m)} Std${mj})` });
  }
  return {
    groups: MONATE_KURZ, bars, stacks, values, mainBar: String(main), unit: 'Std',
    title: `Hallenbelegung ${jahreText(jahre)} je Monat: Abo, Einzelbuchungen und Jugendtraining`,
    emptyText: 'Keine Hallenbuchungen und kein Jugendtraining im gewählten Zeitraum',
  };
}

/**
 * Referenzwerte der Hallenstunden für die Jahre vor 2025 (Vorgabe Vorstand, Dezember 2026).
 * Die Buchungsdaten vor 2025 sind im Portal unvollständig übernommen (z. B. 2024 nur Abos Januar–April),
 * daher zählen im Jahresvergleich für diese Jahre die festen Werte: Abo + Jugend + Einzelbuchung.
 */
export const HALLE_REFERENZ_BIS = 2024;
export const HALLE_REFERENZ: Record<number, { abo: number; jugend: number; einzel: number }> = {
  2022: { abo: 970, jugend: 554, einzel: 283 },
  2023: { abo: 1569, jugend: 654, einzel: 696 },
  2024: { abo: 991, jugend: 847, einzel: 409 },
};

/** Gesamtstunden der Referenzwerte eines Jahres (null, wenn für das Jahr kein Referenzwert gilt) */
export function halleReferenzStunden(jahr: number): number | null {
  if (jahr > HALLE_REFERENZ_BIS) return null;
  const r = HALLE_REFERENZ[jahr];
  return r ? r.abo + r.jugend + r.einzel : null;
}

/**
 * Gesamtstunden je Kalenderjahr für fünf Jahre als gestapelte Balken: Abo, Jugendtraining (halleStundenLesen: Buchungen auf
 * „Jugendtraining“ und feste Belegungen Art Training auf Hallenplätzen, eigene Farbe), Einzelbuchung und künftige Einzelbuchungen. Bis einschließlich 2024 gelten die Referenzwerte (HALLE_REFERENZ)
 * statt der unvollständig übernommenen Buchungsdaten.
 */
export async function chartHalleJahre(db: Db): Promise<Stacked> {
  const bis = Number(heute().slice(0, 4)), von = bis - 4;
  const std = await halleStundenLesen(db, `${von}-01-01`, `${bis}-12-31`);
  const values: StackVal[] = [];
  const groups: string[] = [];
  for (let j = von; j <= bis; j++) {
    const grp = j - von + 1;
    groups.push(String(j));
    const add = (stack: string, v: number) => { if (v > 0) values.push({ grp, bar: 'H', stack, value: runden(v) }); };
    const ref = j <= HALLE_REFERENZ_BIS ? HALLE_REFERENZ[j] : undefined;
    if (ref) { add(HAL_ABO, ref.abo); add(HAL_JUGEND, ref.jugend); add(HAL_EINZEL, ref.einzel); continue; }
    const art = (a: string) => std.filter((s) => s.jahr === j && s.art === a).reduce((x, s) => x + s.stunden, 0);
    add(HAL_ABO, art(HAL_ABO)); add(HAL_JUGEND, art(HAL_JUGEND)); add(HAL_EINZEL, art(HAL_EINZEL)); add(HAL_EINZEL_PLAN, art(HAL_EINZEL_PLAN));
  }
  const arten: Legend[] = [
    { key: HAL_ABO, text: 'Abo', color: '#5899DA' },
    { key: HAL_JUGEND, text: 'Jugendtraining', color: '#19A979' },
    { key: HAL_EINZEL, text: 'Einzelbuchung', color: '#E8743B' },
    { key: HAL_EINZEL_PLAN, text: 'Einzelbuchung zukünftig', color: '#E8743B', hatch: true },
  ];
  const stacks = arten.filter((a) => values.some((v) => v.stack === a.key));
  const refText = von <= HALLE_REFERENZ_BIS ? ` (bis ${HALLE_REFERENZ_BIS} Referenzwerte)` : '';
  return {
    groups, bars: [{ key: 'H', text: 'Stunden' }], stacks, values, mainBar: 'H', unit: 'Std',
    title: `Hallenstunden ${von} - ${bis} je Jahr: Abo, Jugendtraining und Einzelbuchungen${refText}`,
    emptyText: 'Keine Hallenstunden im Zeitraum',
  };
}

/** Jahre mit Daten (von/bis) für die Mehrfachauswahl der Diagramme Jugend, Halle und Finanzen */
export async function datenJahre(db: Db): Promise<{ jugend: [number | null, number | null]; halle: [number | null, number | null]; fin: [number | null, number | null] }> {
  const [j] = await db`select extract(year from min(datum))::int as von, extract(year from max(datum))::int as bis from tco.jrueckm where datum >= '2000-01-01'`;
  const [h] = await db`select extract(year from min(datum))::int as von, extract(year from max(datum))::int as bis from tco.bookings where datum >= '2000-01-01' and status in ('1', '3', '5')`;
  const [f] = await db`select min(jahr)::int as von, max(jahr)::int as bis from tco.fibuchungen`;
  return { jugend: [j?.von ?? null, j?.bis ?? null], halle: [h?.von ?? null, h?.bis ?? null], fin: [f?.von ?? null, f?.bis ?? null] };
}
