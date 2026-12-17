/**
 * Eigene Werte: sicherer Abfragebau – Definition → SQL-Text mit Parametern, ohne Datenbank.
 *
 * Sicherheit:
 *   - Tabellen und Felder nur aus dem Verzeichnis (verzeichnis.ts) und nur, wenn freigegeben bzw. nicht gesperrt; Bezeichner
 *     stammen aus dem Systemkatalog und werden zusätzlich als Bezeichner gequotet (wie postgres.js `sql(name)`).
 *   - Werte (Filter, Zeitraum, Stichtag) gehen ausschließlich als Parameter ($n) mit festem Typ an die Datenbank.
 *   - Verknüpfungen nur entlang erkannter Fremdschlüssel bzw. der im Code hinterlegten Verknüpfungen (n:1).
 *   - Operatoren, Funktionen und Zeiteinheiten aus festen Listen; berechnete Spalten sind fest im Code (quellen.ts).
 * Ausgeführt wird in rechnen.ts in einer lesenden Transaktion mit Zeitlimit.
 */
import { FUNKTION_TEXT as FUNKTION_NAME, GRUPPEN_TRENNER, MAX_EBENEN, MAX_GRUPPEN, MAX_LISTE, MAX_VERBLEIB_JAHRE, type Definition, type Einheit, type FeldTyp, type Filter, type Quelle, type ZeitEinheit } from './modell.js';
import { zahlLesen as zahl } from '../../../../server/src/zahlen.js';

export class AbfrageFehler extends Error {}

export interface Periode { key: string; label: string; ende?: string }
export interface Abfrage {
  text: string;
  params: unknown[];
  /** verwendete Tabellen (Quelle und verknüpfte) – für die Rechteprüfung */
  tabellen: string[];
  personenbezogen: boolean;
  /** Gruppierung nach Zeit: alle Zeiträume in Reihenfolge (auch ohne Daten); null = nur vorhandene Gruppen */
  perioden: Periode[] | null;
  /** Bestand je Zeitraum (Stichtag + Gruppierung nach Zeit): Gesamtwert = letzter Zeitraum */
  bestand: boolean;
  gruppiert: boolean;
  zeitraumText: string;
  /** Liste (#704, L3): Spalten in der Reihenfolge c0, c1 … der Zeilen */
  liste?: { text: string; typ: FeldTyp }[];
}

export interface BauOptionen {
  /** Jahr der Sitzung bzw. übergebenes Jahr */
  jahr: number;
  /** heutiges Datum JJJJ-MM-TT */
  heute: string;
  /** Werte des Vorjahrs (Zeitraum um ein Jahr zurück) */
  vorjahr?: boolean;
  /** nur diese Gruppen – zu einer zusammengefasst (Mindestgruppe) */
  zusammen?: string[];
}

/** {"a","b"} – Anführungszeichen und Backslash maskiert */
export const arrayLiteral = (l: string[]) => `{${l.map((w) => `"${w.replace(/["\\]/g, '\\$&')}"`).join(',')}}`;
const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;
const CAST: Record<FeldTyp, string> = { ZAHL: 'numeric', DATUM: 'date', TEXT: 'text', JANEIN: 'boolean' };
const INTERVALL: Record<Einheit, string> = { TAG: 'day', MONAT: 'month', JAHR: 'year' };
const VERGLEICH = new Set(['=', '<>', '<', '<=', '>', '>=']);
export const MONATE = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

// ---------------------------------------------------------------- Datum (ohne Zeitzonen: reine Kalenderrechnung)
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (j: number, m: number, t: number) => `${j}-${pad(m)}-${pad(t)}`;
const teile = (d: string) => d.split('-').map(Number) as [number, number, number];
const monatsEnde = (j: number, m: number) => new Date(Date.UTC(j, m, 0)).getUTCDate();
/** Datum minus n Jahre (29.02. → 28.02.) */
export function jahreZurueck(d: string, n: number): string {
  const [j, m, t] = teile(d);
  return iso(j - n, m, Math.min(t, monatsEnde(j - n, m)));
}
const kleiner = (a: string, b: string) => (a < b ? a : b);
export const datumDe = (d: string) => { const [j, m, t] = teile(d); return `${pad(t)}.${pad(m)}.${j}`; };

/** Eingabe eines Datums: JJJJ-MM-TT oder TT.MM.JJJJ */
export function datumLesen(s: string): string | null {
  const a = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  const b = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s.trim());
  const [j, m, t] = a ? [Number(a[1]), Number(a[2]), Number(a[3])] : b ? [Number(b[3]), Number(b[2]), Number(b[1])] : [0, 0, 0];
  if (!j || m < 1 || m > 12 || t < 1 || t > monatsEnde(j, m)) return null;
  return iso(j, m, t);
}
/** Zahl in deutscher Schreibweise (gemeinsame Regel, server/src/zahlen.ts): 1.234,5 / 1234.5; leer oder ungültig → null */
export function zahlLesen(s: string): number | null {
  const n = zahl(s);
  return n === null || Number.isNaN(n) ? null : n;
}

/** Schlüssel eines Zeitraums: 2026-03, 2026-Q1, 2026 */
export function periodenKey(d: string, e: ZeitEinheit): string {
  const [j, m] = teile(d);
  return e === 'JAHR' ? String(j) : e === 'QUARTAL' ? `${j}-Q${Math.floor((m - 1) / 3) + 1}` : `${j}-${pad(m)}`;
}
/** Beschriftung: „Mär“ bzw. „Mär 26“ (über mehrere Jahre), „Q1“ bzw. „Q1 26“, „2026“ */
export function periodenLabel(key: string, mehrereJahre: boolean): string {
  const j = key.slice(0, 4), r = key.slice(5);
  if (!r) return j;
  const t = r.startsWith('Q') ? r : MONATE[Number(r) - 1] ?? r;
  return mehrereJahre ? `${t} ${j.slice(2)}` : t;
}
/** Zeiträume von … bis (je Einheit), Ende eines Zeitraums höchstens „bis“ */
export function perioden(von: string, bis: string, e: ZeitEinheit): Periode[] {
  const out: Periode[] = [];
  let [j, m] = teile(von);
  if (e === 'QUARTAL') m = Math.floor((m - 1) / 3) * 3 + 1;
  if (e === 'JAHR') m = 1;
  const schritt = e === 'JAHR' ? 12 : e === 'QUARTAL' ? 3 : 1;
  for (let i = 0; i < 1000; i++) {
    const start = iso(j, m, 1);
    if (start > bis) break;
    let ej = j, em = m + schritt - 1;
    while (em > 12) { em -= 12; ej++; }
    out.push({ key: periodenKey(start, e), label: '', ende: kleiner(iso(ej, em, monatsEnde(ej, em)), bis) });
    m += schritt;
    while (m > 12) { m -= 12; j++; }
  }
  const mehrere = new Set(out.map((p) => p.key.slice(0, 4))).size > 1;
  for (const p of out) p.label = periodenLabel(p.key, mehrere);
  return out;
}

/** Zeitraum der Berechnung (mit Vorjahr) */
export function zeitraumVon(d: Definition, o: BauOptionen): { von: string | null; bis: string | null; stichtag: string | null; bezug: string; text: string } {
  const n = o.vorjahr ? 1 : 0;
  const jahr = o.jahr - n;
  const heute = jahreZurueck(o.heute, n);
  const z = d.zeitraum;
  if (z.art === 'JAHR') return { von: `${jahr}-01-01`, bis: `${jahr}-12-31`, stichtag: null, bezug: `${jahr}-12-31`, text: String(jahr) };
  if (z.art === 'LETZTE12') {
    const [j, m] = teile(heute);
    const vm = m - 11 <= 0 ? m + 1 : m - 11, vj = m - 11 <= 0 ? j - 1 : j;
    return { von: iso(vj, vm, 1), bis: heute, stichtag: null, bezug: heute, text: `letzte 12 Monate bis ${datumDe(heute)}` };
  }
  if (z.art === 'STICHTAG') {
    const basis = z.stichtag === 'HEUTE' ? heute : z.stichtag === 'DATUM' && z.datum ? jahreZurueck(datumLesen(z.datum) ?? `${o.jahr}-12-31`, n) : `${jahr}-12-31`;
    return { von: null, bis: null, stichtag: basis, bezug: basis, text: `Stichtag ${datumDe(basis)}` };
  }
  return { von: null, bis: null, stichtag: null, bezug: heute, text: 'gesamt' };
}

/** Feldbezug: „spalte“ oder Pfad „verknuepfung.….spalte“ mit bis zu MAX_EBENEN Verknüpfungen */
const REF = new RegExp(`^[a-z_][a-z0-9_]*(?:\\.[a-z_][a-z0-9_]*){0,${MAX_EBENEN}}$`);

/**
 * Definition → SQL-Text und Parameter. quellen: Verzeichnis (alle Tabellen); wirft AbfrageFehler mit verständlicher Meldung.
 */
export function abfrageBauen(quellen: Map<string, Quelle>, d: Definition, o: BauOptionen): Abfrage {
  const q = quellen.get(d.quelle);
  if (!q) throw new AbfrageFehler(`Die Datenquelle „${d.quelle}“ gibt es nicht.`);
  if (!q.freigegeben) throw new AbfrageFehler(`Die Datenquelle „${q.name}“ ist nicht freigegeben.`);
  const params: unknown[] = [];
  // Listen als Array-Literal in einem Textparameter (wie die Tabellenansicht) – die Werte bleiben Parameter
  const p = (v: unknown, cast: string) => { params.push(Array.isArray(v) ? arrayLiteral(v.map(String)) : v); return `$${params.length}::${cast}`; };
  const zr = zeitraumVon(d, o);
  const bestand = d.zeitraum.art === 'STICHTAG' && d.gruppierung.art === 'ZEIT';
  let bezugSql: string | null = bestand ? 'p.d' : null;
  const bezug = () => (bezugSql ??= p(zr.bezug, 'date'));
  const heuteSql = (() => { let s: string | null = null; return () => (s ??= p(jahreZurueck(o.heute, o.vorjahr ? 1 : 0), 'date')); })();

  /** Joins je Pfad („konto“, „konto.profitcenter“) – Eltern stehen immer vor ihren Kindern */
  type Joins = Map<string, { alias: string; quelle: Quelle; ziel: string; von: string; feld: string; text: boolean }>;
  interface Feld { sql: string; typ: FeldTyp; text: string; tabelle: string }
  /** Feldbezüge ab einer Tabelle (Start-Quelle „t“ oder Tabelle einer Unterabfrage „hat viele“) auflösen */
  const aufloeser = (basis: Quelle, basisAlias: string, joins: Joins, praefix: string) => (ref: string): Feld => {
    if (!REF.test(ref ?? '')) throw new AbfrageFehler(`Ungültiger Feldbezug „${String(ref).slice(0, 60)}“.`);
    const teile = ref.split('.');
    const name = teile.pop()!;
    let qq = basis, alias = basisAlias, pfad = '';
    for (const h of teile) {
      const v = qq.verknuepfungen.find((x) => x.feld === h);
      if (!v) throw new AbfrageFehler(`„${h}“ ist keine Verknüpfung der Tabelle „${qq.name}“.`);
      const z = quellen.get(v.tabelle);
      if (!z || !z.freigegeben) throw new AbfrageFehler(`Die verknüpfte Tabelle „${z?.name ?? v.tabelle}“ ist nicht freigegeben.`);
      if (!qq.spalten.some((s) => s.name === v.feld && !s.sql)) throw new AbfrageFehler(`Verknüpfungsfeld „${v.feld}“ gibt es nicht.`);
      if (!z.spalten.some((s) => s.name === v.ziel && !s.sql)) throw new AbfrageFehler(`Zielfeld „${v.ziel}“ gibt es nicht.`);
      pfad = pfad ? `${pfad}.${h}` : h;
      let j = joins.get(pfad);
      if (!j) { j = { alias: `${praefix}${joins.size + 1}`, quelle: z, ziel: v.ziel, von: alias, feld: v.feld, text: v.herkunft === 'SCHLUESSEL' }; joins.set(pfad, j); }
      qq = z; alias = j.alias;
    }
    const s = qq.spalten.find((x) => x.name === name);
    if (!s) throw new AbfrageFehler(`Das Feld „${ref}“ gibt es in „${qq.name}“ nicht.`);
    if (s.gesperrt) throw new AbfrageFehler(`Das Feld „${s.text}“ (${qq.name}) ist gesperrt.`);
    let sql = s.sql ? `(${s.sql.replace(/\$A/g, alias).replace(/\$B/g, () => bezug())})` : `${alias}.${ident(s.name)}`;
    if (s.zeitstempel) sql = `(${sql})::date`;
    return { sql, typ: s.typ, text: s.text, tabelle: qq.tabelle };
  };
  // fachliche Schlüssel können in den Tabellen verschiedene Datentypen haben → als Text vergleichen
  const gleich = (a: string, b: string, alsText: boolean) => (alsText ? `${a}::text = ${b}::text` : `${a} = ${b}`);
  const joinSql = (joins: Joins) => [...joins.values()].map((j) =>
    ` left join tco.${ident(j.quelle.tabelle)} ${j.alias} on ${gleich(`${j.alias}.${ident(j.ziel)}`, `${j.von}.${ident(j.feld)}`, j.text)}`).join('');
  const joins: Joins = new Map();
  const feld = aufloeser(q, 't', joins, 'j');

  // ---------------------------------------------------------------- „hat viele“ (1:n, #656 Stufe 2)
  /** weitere Tabellen in Unterabfragen (Rechteprüfung, Personenbezug) */
  const unterTabellen: Quelle[] = [];
  let unterNr = 0;
  /** Unterabfrage über eine Tabelle, die auf die Start-Quelle verweist: from/where (Verknüpfung, Zeitraum, Bedingungen) */
  function unter(ueber: string, bedingungen: Filter[], text: string): { von: string; wo: string; feld: (ref: string) => Feld; joins: Joins } {
    const [kt, kf] = String(ueber).split('.');
    const k = q!.kinder?.find((x) => x.tabelle === kt && x.feld === kf);
    if (!k) throw new AbfrageFehler(`„${text}“: „${String(ueber).slice(0, 60)}“ ist keine Tabelle, die zu „${q!.name}“ gehört.`);
    const z = quellen.get(k.tabelle);
    if (!z || !z.freigegeben) throw new AbfrageFehler(`Die Tabelle „${z?.name ?? k.tabelle}“ ist nicht freigegeben.`);
    if (!z.spalten.some((s) => s.name === k.feld && !s.sql) || !q!.spalten.some((s) => s.name === k.ziel && !s.sql)) throw new AbfrageFehler(`„${text}“: Verknüpfungsfeld fehlt.`);
    if (!unterTabellen.includes(z)) unterTabellen.push(z);
    const alias = `u${++unterNr}`;
    const uj: Joins = new Map();
    const f = aufloeser(z, alias, uj, `${alias}j`);
    const wo = [gleich(`${alias}.${ident(k.feld)}`, `t.${ident(k.ziel)}`, k.herkunft === 'SCHLUESSEL')];
    // Zeitraum der Auswertung gilt auch für die Zeilen der Tabelle (z. B. Verkäufe im Jahr), sofern sie ein Datumsfeld hat
    if (z.zeitfeld && d.zeitraum.art !== 'ALLE') {
      const zf = f(z.zeitfeld);
      const [von, bis] = zr.von && zr.bis ? [zr.von, zr.bis] : zr.stichtag ? [`${zr.stichtag.slice(0, 4)}-01-01`, zr.stichtag] : [null, null];
      if (von && bis && zf.typ === 'DATUM') wo.push(`${zf.sql} >= ${p(von, 'date')}`, `${zf.sql} <= ${p(bis, 'date')}`);
    }
    for (const b of bedingungen) {
      if (b.op === 'HAT' || b.op === 'HAT_NICHT') throw new AbfrageFehler(`„${text}“: „hat …“ lässt sich nicht verschachteln.`);
      wo.push(bedingungMit(f)(b));
    }
    return { von: `tco.${ident(z.tabelle)} ${alias}${joinSql(uj)}`, wo: wo.join(' and '), feld: f, joins: uj };
  }

  function wert(typ: FeldTyp, w: string, text: string): unknown {
    if (typ === 'ZAHL') { const n = zahlLesen(w); if (n === null) throw new AbfrageFehler(`Filter „${text}“: „${w}“ ist keine Zahl.`); return String(n); }
    if (typ === 'DATUM') { const x = datumLesen(w); if (!x) throw new AbfrageFehler(`Filter „${text}“: „${w}“ ist kein Datum (TT.MM.JJJJ).`); return x; }
    if (typ === 'JANEIN') {
      const t = w.trim().toLowerCase();
      if (['ja', 'true', '1', 'wahr', 'x'].includes(t)) return 'true';
      if (['nein', 'false', '0', 'falsch', ''].includes(t)) return 'false';
      throw new AbfrageFehler(`Filter „${text}“: bitte „ja“ oder „nein“.`);
    }
    return w;
  }

  const bedingungMit = (feld: (ref: string) => Feld) => (f: Filter): string => {
    if (f.op === 'HAT' || f.op === 'HAT_NICHT') {
      // „hat mindestens einen / keinen Eintrag in …“ – nur ab der Start-Quelle
      if (feld !== startFeld) throw new AbfrageFehler('„hat …“ geht nur über Tabellen, die zur Datenquelle gehören.');
      const u = unter(f.feld, f.bedingungen ?? [], 'Filter');
      return `${f.op === 'HAT_NICHT' ? 'not ' : ''}exists (select 1 from ${u.von} where ${u.wo})`;
    }
    const x = feld(f.feld);
    const w = f.wert ?? '';
    switch (f.op) {
      case 'LEER': return `(${x.sql} is null${x.typ === 'TEXT' ? ` or ${x.sql} = ''` : ''})`;
      case 'NICHT_LEER': return `(${x.sql} is not null${x.typ === 'TEXT' ? ` and ${x.sql} <> ''` : ''})`;
      case 'ENTHAELT': return `strpos(lower(${x.sql}::text), lower(${p(w, 'text')})) > 0`;
      case 'BEGINNT': { const v = p(w, 'text'); return `left(lower(${x.sql}::text), length(${v})) = lower(${v})`; }
      case 'LISTE': {
        const l = w.split(';').map((s) => s.trim()).filter(Boolean);
        if (!l.length || l.length > 100) throw new AbfrageFehler(`Filter „${x.text}“: 1 bis 100 Werte, getrennt mit „;“.`);
        return `${x.sql}::text = any(${p(l.map((s) => String(wert(x.typ, s, x.text))), 'text[]')})`;
      }
      case 'RELATIV': {
        if (x.typ !== 'DATUM') throw new AbfrageFehler(`Filter „${x.text}“: „in den letzten …“ geht nur mit einem Datumsfeld.`);
        const n = zahlLesen(w);
        if (n === null || n < 0 || n > 1000 || !Number.isInteger(n)) throw new AbfrageFehler(`Filter „${x.text}“: Anzahl als ganze Zahl angeben.`);
        const e = INTERVALL[f.einheit ?? 'MONAT'];
        return `(${x.sql} >= (${heuteSql()} - ${p(n, 'int')} * interval '1 ${e}')::date and ${x.sql} <= ${heuteSql()})`;
      }
      default:
        if (!VERGLEICH.has(f.op)) throw new AbfrageFehler(`Unbekannter Operator „${String(f.op).slice(0, 20)}“.`);
        return `${x.sql} ${f.op} ${p(wert(x.typ, w, x.text), CAST[x.typ])}`;
    }
  };
  const startFeld = feld;
  const bedingung = bedingungMit(feld);

  // ---------------------------------------------------------------- Zeitraum
  const wo: string[] = [];
  let periodenListe: Periode[] | null = null;
  let von: string | null = null;
  if (d.zeitraum.art !== 'ALLE') {
    const zfRef = d.zeitraum.feld || q.zeitfeld;
    if (!zfRef) throw new AbfrageFehler(`Für den Zeitraum bitte ein Datumsfeld wählen – „${q.name}“ hat keins vorgegeben.`);
    const zf = feld(zfRef);
    if (d.zeitraum.art === 'JAHR' && zf.typ === 'ZAHL') {
      wo.push(`${zf.sql} = ${p(o.jahr - (o.vorjahr ? 1 : 0), 'int')}`);
    } else if (zf.typ !== 'DATUM') {
      throw new AbfrageFehler(`Zeitraum: „${zf.text}“ ist kein Datumsfeld.`);
    } else if (d.zeitraum.art === 'STICHTAG') {
      const bfRef = d.zeitraum.bisFeld || q.bisfeld;
      const bf = bfRef ? feld(bfRef) : null;
      if (bf && bf.typ !== 'DATUM') throw new AbfrageFehler(`Stichtag: „${bf.text}“ ist kein Datumsfeld.`);
      const s = bestand ? 'p.d' : p(zr.stichtag, 'date');
      wo.push(`${zf.sql} <= ${s}`);
      if (bf) wo.push(`(${bf.sql} is null or ${bf.sql} > ${s})`);
      if (bestand) {
        const st = zr.stichtag!;
        const [sj] = teile(st);
        von = d.gruppierung.einheit === 'JAHR' ? `${sj - 9}-01-01` : `${sj}-01-01`;
        periodenListe = perioden(von, st, d.gruppierung.einheit);
      }
    } else {
      wo.push(`${zf.sql} >= ${p(zr.von, 'date')}`, `${zf.sql} <= ${p(zr.bis, 'date')}`);
    }
  }
  for (const f of d.filter) wo.push(bedingung(f));

  // ---------------------------------------------------------------- Liste (#704, Stufe L3): einzelne Zeilen statt Kennzahlen
  if (d.ausgabe.art === 'LISTE') {
    const spalten = d.ausgabe.spalten ?? [];
    if (!spalten.length) throw new AbfrageFehler('Für eine Liste bitte mindestens ein Feld als Spalte wählen.');
    const fs = spalten.map((r) => feld(r));
    const s = d.ausgabe.sortierung?.feld ? feld(d.ausgabe.sortierung.feld) : null;
    const ordnung = s ? `${s.sql} ${d.ausgabe.sortierung!.absteigend ? 'desc' : 'asc'} nulls last, ` : '';
    const tab = [q.tabelle, ...[...joins.values()].map((j) => j.quelle.tabelle)];
    const pers = !!q.person || [...joins.values()].some((j) => !!j.quelle.person);
    const sel = fs.map((f, i) => `${f.sql} as ${ident(`c${i}`)}`).join(', ');
    const w = wo.length ? ` where ${wo.join(' and ')}` : '';
    return {
      text: `select ${sel} from tco.${ident(q.tabelle)} t${joinSql(joins)}${w} order by ${ordnung}${fs.map((_f, i) => i + 1).join(', ')} limit ${MAX_LISTE + 1}`,
      params, tabellen: [...new Set(tab)], personenbezogen: pers, perioden: null, bestand: false, gruppiert: false, zeitraumText: zr.text,
      liste: fs.map((f) => ({ text: f.text, typ: f.typ })),
    };
  }

  // ---------------------------------------------------------------- Verbleib (Kohorte, #656 Stufe 5)
  /**
   * Anteil in % der Personen (bzw. Zeilen) einer Gruppe nach Zeit (Jahrgang), die k.jahre nach ihrem Beginn noch dabei sind.
   * Beginn = Datumsfeld der Gruppierung, Ende = k.feld (leer = noch dabei). Nenner: alle, deren Jahrestag schon erreicht ist;
   * Zähler: davon die, deren Ende leer ist oder nicht vor dem Jahrestag liegt und die die Bedingungen der Kennzahl erfüllen.
   */
  function verbleib(k: Definition['kennzahlen'][number]): string {
    if (d.gruppierung.art !== 'ZEIT' || bestand) throw new AbfrageFehler(`„${k.name}“: Verbleib braucht eine Gruppierung nach Zeit (z. B. Eintrittsjahr) ohne Stichtag.`);
    const n = Number(k.jahre);
    if (!Number.isInteger(n) || n < 0 || n > MAX_VERBLEIB_JAHRE) throw new AbfrageFehler(`„${k.name}“: Jahre als ganze Zahl von 0 bis ${MAX_VERBLEIB_JAHRE} angeben.`);
    const sRef = d.gruppierung.feld || d.zeitraum.feld || q!.zeitfeld;
    if (!sRef) throw new AbfrageFehler(`„${k.name}“: Für den Verbleib bitte ein Datumsfeld für den Beginn wählen.`);
    const s = feld(sRef);
    if (!k.feld) throw new AbfrageFehler(`„${k.name}“: Für den Verbleib bitte das Feld für das Ende wählen (z. B. Austritt).`);
    const e = feld(k.feld);
    if (s.typ !== 'DATUM' || e.typ !== 'DATUM') throw new AbfrageFehler(`„${k.name}“: Beginn und Ende müssen Datumsfelder sein.`);
    const tag = `(${s.sql} + ${p(n, 'int')} * interval '1 year')::date`;
    const messbar = `${s.sql} is not null and ${tag} <= ${heuteSql()}`;
    const bleibt = [`(${e.sql} is null or ${e.sql} >= ${tag})`, ...k.filter.map(bedingung)].join(' and ');
    const wer = personSql() ?? '*';
    const zaehl = (w: string) => `count(${wer === '*' ? '*' : `distinct ${wer}`}) filter (where ${w})`;
    return `100.0 * ${zaehl(`${messbar} and ${bleibt}`)} / nullif(${zaehl(messbar)}, 0)`;
  }
  /** Personenspalte der Start-Quelle oder der ersten personenbezogenen verknüpften Tabelle (wie die Mindestgruppe) */
  const personSql = (): string | null => {
    if (q.person) return `t.${ident(q.person)}`;
    for (const j of joins.values()) if (j.quelle.person) return `${j.alias}.${ident(j.quelle.person)}`;
    return null;
  };

  // ---------------------------------------------------------------- Kennzahlen
  const aggs: string[] = [];
  for (const k of d.kennzahlen) {
    if (!/^k\d{1,3}$/.test(k.id)) throw new AbfrageFehler(`Ungültige Id „${String(k.id).slice(0, 10)}“.`);
    if (k.ueber) {
      // Wert je Zeile der Start-Quelle aus der Tabelle „hat viele“ (innen), dann über die Gruppe zusammengefasst (außen)
      if (bestand) throw new AbfrageFehler(`„${k.name}“: Werte aus „hat viele“ gehen nicht beim Bestand je Zeitraum – bitte nach Feld gruppieren oder Zeitraum ändern.`);
      const u = unter(k.ueber, k.filter, k.name);
      const innen = k.innen ?? 'ANZAHL';
      const f = k.feld ? u.feld(k.feld) : null;
      const zahl = () => { if (!f || f.typ !== 'ZAHL') throw new AbfrageFehler(`„${k.name}“: ${FUNKTION_NAME[innen]} braucht ein Zahlenfeld.`); return f.sql; };
      let i: string;
      switch (innen) {
        case 'ANZAHL': i = `count(${f ? f.sql : '*'})`; break;
        case 'EINDEUTIG': if (!f) throw new AbfrageFehler(`„${k.name}“: „Anzahl eindeutig“ braucht ein Feld.`); i = `count(distinct ${f.sql})`; break;
        case 'SUMME': i = `coalesce(sum(${zahl()}), 0)`; break;
        case 'MITTEL': i = `avg(${zahl()})`; break;
        case 'MIN': i = `min(${zahl()})`; break;
        case 'MAX': i = `max(${zahl()})`; break;
        default: throw new AbfrageFehler(`Unbekannte Berechnung „${String(innen).slice(0, 20)}“.`);
      }
      const v = `(select ${i} from ${u.von} where ${u.wo})`;
      const aussen: Record<string, string> = { SUMME: `coalesce(sum(${v}), 0)`, MITTEL: `avg(${v})`, MIN: `min(${v})`, MAX: `max(${v})`, ANZAHL: `count(*) filter (where coalesce(${v}, 0) <> 0)` };
      const a = aussen[k.funktion];
      if (!a) throw new AbfrageFehler(`„${k.name}“: zusammenfassen mit Summe, Mittelwert, Minimum, Maximum oder Anzahl.`);
      aggs.push(`(${a})::float8 as ${ident(`w_${k.id}`)}`);
      continue;
    }
    if (k.funktion === 'VERBLEIB') { aggs.push(`(${verbleib(k)})::float8 as ${ident(`w_${k.id}`)}`); continue; }
    const f = k.feld ? feld(k.feld) : null;
    const fil = k.filter.length ? ` filter (where ${k.filter.map(bedingung).join(' and ')})` : '';
    const zahl = () => { if (!f || f.typ !== 'ZAHL') throw new AbfrageFehler(`„${k.name}“: ${k.funktion === 'SUMME' ? 'Summe' : k.funktion === 'MITTEL' ? 'Mittelwert' : 'Minimum/Maximum'} braucht ein Zahlenfeld.`); return f.sql; };
    let a: string;
    switch (k.funktion) {
      case 'ANZAHL': a = `coalesce(count(${f ? f.sql : '*'})${fil}, 0)`; break;
      case 'SUMME': a = `coalesce(sum(${zahl()})${fil}, 0)`; break;
      case 'MITTEL': a = `avg(${zahl()})${fil}`; break;
      case 'MIN': a = `min(${zahl()})${fil}`; break;
      case 'MAX': a = `max(${zahl()})${fil}`; break;
      case 'EINDEUTIG':
        if (!f) throw new AbfrageFehler(`„${k.name}“: „Anzahl eindeutig“ braucht ein Feld.`);
        a = `coalesce(count(distinct ${f.sql})${fil}, 0)`; break;
      default: throw new AbfrageFehler(`Unbekannte Berechnung „${String(k.funktion).slice(0, 20)}“.`);
    }
    aggs.push(`(${a})::float8 as ${ident(`w_${k.id}`)}`);
  }

  // ---------------------------------------------------------------- Gruppierung
  let gexpr: string | null = null;
  if (d.gruppierung.art === 'ZEIT' && !bestand) {
    const gRef = d.gruppierung.feld || d.zeitraum.feld || q.zeitfeld;
    if (!gRef) throw new AbfrageFehler('Für die Gruppierung nach Zeit bitte ein Datumsfeld wählen.');
    const g = feld(gRef);
    if (g.typ !== 'DATUM') throw new AbfrageFehler(`Gruppierung nach Zeit: „${g.text}“ ist kein Datumsfeld.`);
    const fmt = d.gruppierung.einheit === 'JAHR' ? 'YYYY' : d.gruppierung.einheit === 'QUARTAL' ? 'YYYY-"Q"Q' : 'YYYY-MM';
    gexpr = `to_char(${g.sql}, '${fmt}')`;
    if (zr.von && zr.bis) periodenListe = perioden(zr.von, zr.bis, d.gruppierung.einheit);
  } else if (d.gruppierung.art === 'FELD') {
    if (!d.gruppierung.feld) throw new AbfrageFehler('Für die Gruppierung bitte ein Feld wählen.');
    const alsText = (ref: string) => {
      const g = feld(ref);
      return g.typ === 'JANEIN' ? `case when ${g.sql} then 'Ja' when not ${g.sql} then 'Nein' else '' end`
        : g.typ === 'DATUM' ? `coalesce(to_char(${g.sql}, 'YYYY-MM-DD'), '')` : `coalesce(${g.sql}::text, '')`;
    };
    gexpr = alsText(d.gruppierung.feld);
    // zweites Feld (Heatmap): Paar „Wert 1 | Wert 2“
    if (d.gruppierung.feld2) gexpr = `(${gexpr} || '${GRUPPEN_TRENNER}' || ${alsText(d.gruppierung.feld2)})`;
  }

  // ---------------------------------------------------------------- Personenbezug (Mindestgruppe)
  const tabellen = [q.tabelle, ...[...joins.values()].map((j) => j.quelle.tabelle), ...unterTabellen.map((x) => x.tabelle)];
  let person: string | null = q.person ? `t.${ident(q.person)}` : null;
  if (!person) for (const j of joins.values()) if (j.quelle.person) { person = `${j.alias}.${ident(j.quelle.person)}`; break; }
  if (!person && unterTabellen.some((x) => x.person)) {
    throw new AbfrageFehler(`„${unterTabellen.find((x) => x.person)!.name}“ ist personenbezogen – dafür bitte bei einer Tabelle mit Personen starten (z. B. Mitglieder).`);
  }
  if (person) aggs.push(`count(distinct ${person})::int as personen`);

  const vonSql = `tco.${ident(q.tabelle)} t${joinSql(joins)}`;
  const wobei = wo.length ? ` where ${wo.join(' and ')}` : '';
  let text: string;
  if (bestand) {
    const pl = periodenListe!;
    text = `select p.k as g, false as gesamt, ${aggs.join(', ')} from unnest(${p(pl.map((x) => x.key), 'text[]')}, ${p(pl.map((x) => x.ende), 'date[]')}) as p(k, d)`
      + ` cross join ${vonSql}${wobei} group by p.k order by p.k`;
    // je Zeitraum die Sätze, die am Ende des Zeitraums (p.d) gelten – die Bedingungen stehen im where
  } else if (gexpr && o.zusammen) {
    text = `select ${aggs.join(', ')} from ${vonSql}${wobei}${wobei ? ' and' : ' where'} ${gexpr} = any(${p(o.zusammen, 'text[]')})`;
  } else if (gexpr) {
    text = `select ${gexpr} as g, grouping(${gexpr}) = 1 as gesamt, ${aggs.join(', ')} from ${vonSql}${wobei}`
      + ` group by grouping sets ((${gexpr}), ()) order by 2 desc, 1 limit ${MAX_GRUPPEN + 2}`;
  } else {
    text = `select null::text as g, true as gesamt, ${aggs.join(', ')} from ${vonSql}${wobei}`;
  }
  return {
    text, params, tabellen: [...new Set(tabellen)], personenbezogen: !!person,
    perioden: periodenListe, bestand, gruppiert: d.gruppierung.art !== 'KEINE', zeitraumText: zr.text,
  };
}
