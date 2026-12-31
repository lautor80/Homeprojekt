/**
 * Clubhausabrechnung aus Zetteln und Bons (30.12.2026, Regeln von Torsten) – ohne Datenbank und ohne KI, gemeinsam für Server
 * (fi/zettel.ts, fi/zettel-aufstellung.ts) und Oberfläche (web/fi/ZettelDialog.tsx).
 *
 *  - Die KI liest und ordnet zu (prompts/clubhausabrechnung.md), gerechnet und gebucht wird nur hier, immer in Cent.
 *  - Die Zeilen eines Summenzettels sind die Positionen, die Einzelbelege dazu nur Nachweis. Vorher war es umgekehrt.
 *  - Doppelte Positionen zählen zu den Ausgaben laut Belegen, werden aber nicht verrechnet.
 *  - Gebucht werden darf erst, wenn `offenePunkte` leer ist.
 */
import { betragLesen, betragText } from '../../../../server/src/zahlen.js';

export type Status = 'verrechnen' | 'doppelt' | 'unklar';
export type Nachweis = 'bon' | 'zettel' | 'teilweise' | 'keiner';
export interface Position {
  id: string;
  /** Name des Summenzettels oder „Einzelbelege“ */
  block: string;
  datum: string | null;
  text: string;
  berechnung: string;
  /** Cent; 0 = nicht bestimmbar */
  betrag: number;
  bonGesamt: number | null;
  pfand: number | null;
  /** '' = keins */
  konto: string;
  status: Status;
  statusGrund: string;
  fiBelegAlt: string;
  nachweis: Nachweis;
  nachweisText: string;
  /** Teil des Betrags mit Kassenbon, Cent */
  belegt: number;
  seiten: number[];
  vermerk: string;
  /** false = schlecht lesbar, muss bestätigt oder geändert werden */
  sicher: boolean;
  /** Hilfe des Portals, z. B. Einzelpreis aus der Preisliste */
  hinweis: string;
}
export interface Summenzettel { name: string; seite: number | null; notiert: number | null; enthaelt: string[]; zuPosition: string | null }
export interface Unterposition { position: string; datum: string | null; betrag: number; nachweisText: string }
export interface Widerspruch { position: string; text: string }
export interface Rueckfrage { position: string; frage: string; auswirkung: number | null; erledigt: boolean }
export interface Abrechnung {
  positionen: Position[]; summenzettel: Summenzettel[]; unterpositionen: Unterposition[]; widersprueche: Widerspruch[]; rueckfragen: Rueckfrage[];
}
export const LEERE_ABRECHNUNG: Abrechnung = { positionen: [], summenzettel: [], unterpositionen: [], widersprueche: [], rueckfragen: [] };

/** Bankeinzahlung: `nr` = schon gebucht (FI-Beleg), null = wird mitgebucht */
/** `nr` = interne Nummer der schon gebuchten Einzahlung, `beleg` = ihre FI-Belegnummer für die Anzeige */
export interface Einzahlung { betrag: number; nr: string | null; beleg?: string | null; datum: string | null }
export interface Eingaben {
  /** wer abrechnet, für Notiz und PDF; darf leer sein */
  name: string;
  datum: string;
  /** bar übergeben, Cent; null = noch nicht angegeben */
  bar: number | null;
  /** Ausgaben zusätzlich zum Bargeld verrechnet? null = noch nicht beantwortet, wird nie geraten */
  verrechnet: boolean | null;
  /** nur bei verrechnet = false: Auslagen sind aus der Kasse erstattet und werden gebucht */
  erstattet: boolean;
  /** letzter gezählter Kassenbestand mit Stichtag und den Buchungen danach, Cent */
  bestand: number | null;
  stichtag: string | null;
  seitZaehlung: number;
  bank: Einzahlung | null;
  /** Positionen mit den Belegen verglichen */
  bestaetigt: boolean;
}

/** frühere Buchung an der Kasse, für den Vorschlag des Gegenkontos beim Einfügen von Text */
export interface Vorbild { text: string; konto: string }
/** Zeile der Clubhaus-Preisliste mit Gültigkeit (JJJJ-MM-TT) */
export interface Preis { text: string; preis: number; ab: string; bis: string }

export const centEur = (c: number) => `${betragText(c / 100)} €`;
export const cent = (euro: number) => Math.round(euro * 100);
const summe = (l: number[]) => l.reduce((s, x) => s + x, 0);

const txt = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const ganz = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && Math.abs(v) < 100_000_000 ? v : null);
const zwei = (n: number) => String(n).padStart(2, '0');
const gueltig = (j: number, m: number, t: number) => { const d = new Date(Date.UTC(j, m - 1, t)); return d.getUTCMonth() === m - 1 && d.getUTCDate() === t; };

/** „14.9.“, „14.09.25“, „2025-09-14“ → JJJJ-MM-TT; ohne Jahr das jüngste Datum, das nicht in der Zukunft liegt */
export function datumLesen(v: unknown, heute: string): string | null {
  const t = typeof v === 'string' ? v.trim() : '';
  const i = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (i) return gueltig(+i[1], +i[2], +i[3]) ? `${i[1]}-${zwei(+i[2])}-${zwei(+i[3])}` : null;
  const d = /^(\d{1,2})\.\s*(\d{1,2})\.?\s*(\d{4}|\d{2})?$/.exec(t);
  if (!d) return null;
  const tag = +d[1], monat = +d[2];
  if (d[3]) { const j = d[3].length === 2 ? 2000 + +d[3] : +d[3]; return gueltig(j, monat, tag) ? `${j}-${zwei(monat)}-${zwei(tag)}` : null; }
  // bis vier Jahre zurück, damit auch der 29.02. gefunden wird
  for (let j = +heute.slice(0, 4), n = 0; n < 5; j--, n++) {
    const iso = `${j}-${zwei(monat)}-${zwei(tag)}`;
    if (gueltig(j, monat, tag) && iso <= heute) return iso;
  }
  return null;
}

const FUELL = new Set(['und', 'fuer', 'von', 'vom', 'der', 'die', 'das', 'mit', 'bei', 'zum', 'zur', 'auslage', 'auslagen', 'rechnung', 'kasse', 'clubhaus', 'tco']);
const woerter = (s: string) => [...new Set(s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .split(/[^a-z]+/).filter((w) => w.length > 2 && !FUELL.has(w)))];

/** Gegenkonto aus früheren Buchungen: das Konto mit den meisten gemeinsamen Wörtern; bei Gleichstand das häufigere */
export function kontoAusVorbild(text: string, vorbilder: Vorbild[]): string {
  const w = woerter(text);
  if (!w.length) return '';
  const punkte = new Map<string, { treffer: number; anzahl: number }>();
  for (const v of vorbilder) {
    const vw = woerter(v.text);
    const treffer = w.filter((x) => vw.includes(x)).length;
    if (!treffer) continue;
    const p = punkte.get(v.konto);
    if (!p || treffer > p.treffer) punkte.set(v.konto, { treffer, anzahl: 1 });
    else if (treffer === p.treffer) p.anzahl++;
  }
  return [...punkte].sort((a, b) => b[1].treffer - a[1].treffer || b[1].anzahl - a[1].anzahl || a[0].localeCompare(b[0]))[0]?.[0] ?? '';
}

/**
 * Preis aus der Preisliste zum Stichtag: das Produkt mit den meisten gemeinsamen Wörtern. Passen mehrere gleich gut zu
 * verschiedenen Preisen, gibt es keinen Hinweis – dann lieber nachfragen als raten.
 */
export function preisAusListe(text: string, stichtag: string, preise: Preis[]): { preis: number; produkt: string } | null {
  const w = woerter(text);
  if (!w.length) return null;
  let beste: { preis: number; produkt: string }[] = [];
  let hoch = 0;
  for (const p of preise) {
    if (!(p.preis > 0) || p.ab > stichtag || p.bis < stichtag) continue;
    const pw = woerter(p.text);
    const treffer = w.filter((x) => pw.includes(x)).length;
    if (!treffer || treffer < hoch) continue;
    if (treffer > hoch) { hoch = treffer; beste = []; }
    beste.push({ preis: p.preis, produkt: p.text });
  }
  return beste.length && beste.every((b) => b.preis === beste[0].preis) ? beste[0] : null;
}

const objekte = (v: unknown, max: number): Record<string, unknown>[] => (Array.isArray(v) ? v : []).filter((x) => x && typeof x === 'object').slice(0, max) as Record<string, unknown>[];
const eins = <T extends string>(v: unknown, erlaubt: readonly T[], sonst: T): T => (erlaubt.includes(v as T) ? v as T : sonst);

/** Antwort der KI prüfen: unbekannte Konten und Seiten fallen weg, Unbekanntes gilt als unklar, Bezüge ins Leere entfallen */
export function abrechnungLesen(roh: unknown, o: { heute: string; konten: ReadonlySet<string>; seiten: number; preise?: Preis[] }): Abrechnung {
  const r = (roh && typeof roh === 'object' ? roh : {}) as Record<string, unknown>;
  const ids = new Set<string>();
  const positionen = objekte(r.positionen, 300).map((p, i): Position => {
    let id = txt(p.id, 20) || `P${i + 1}`;
    while (ids.has(id)) id += 'x';
    ids.add(id);
    const betrag = ganz(p.betrag_cent) ?? 0;
    const text = txt(p.text, 100);
    const datum = datumLesen(p.datum, o.heute);
    const status = eins<Status>(p.status, ['verrechnen', 'doppelt', 'unklar'], 'unklar');
    const konto = txt(p.konto, 10);
    const preis = betrag === 0 ? preisAusListe(text, datum ?? o.heute, o.preise ?? []) : null;
    return {
      id, block: txt(p.block, 60) || 'Einzelbelege', datum, text, berechnung: txt(p.berechnung, 120), betrag,
      bonGesamt: ganz(p.bon_gesamt_cent), pfand: ganz(p.pfand_cent), konto: o.konten.has(konto) ? konto : '', status, statusGrund: txt(p.status_grund, 300),
      fiBelegAlt: txt(p.fi_beleg_alt, 80), nachweis: eins<Nachweis>(p.nachweis, ['bon', 'zettel', 'teilweise', 'keiner'], 'keiner'), nachweisText: txt(p.nachweis_text, 300),
      belegt: ganz(p.belegt_cent) ?? 0, seiten: [...new Set((Array.isArray(p.seiten) ? p.seiten : []).map(ganz).filter((s): s is number => s !== null && s >= 1 && s <= o.seiten))].sort((a, b) => a - b),
      vermerk: txt(p.vermerk, 200), sicher: p.sicher === true,
      hinweis: preis ? `Laut Preisliste kostet ${preis.produkt} ${betragText(preis.preis)} € je Stück` : '',
    };
  });
  const da = (v: unknown) => { const id = txt(v, 20); return ids.has(id) ? id : null; };
  return {
    positionen,
    summenzettel: objekte(r.summenzettel, 60).map((s, i) => ({ name: txt(s.name, 60) || `Summenzettel ${i + 1}`, seite: ganz(s.seite), notiert: ganz(s.notierte_summe_cent),
      enthaelt: [...new Set((Array.isArray(s.enthaelt) ? s.enthaelt : []).map(da).filter((x): x is string => !!x))], zuPosition: da(s.untergeordnet_zu_position) })),
    unterpositionen: objekte(r.unterpositionen, 300).flatMap((u) => { const position = da(u.zu_position); return position ? [{ position, datum: datumLesen(u.datum, o.heute), betrag: ganz(u.betrag_cent) ?? 0, nachweisText: txt(u.nachweis_text, 200) }] : []; }),
    widersprueche: objekte(r.widersprueche, 100).flatMap((w) => { const text = txt(w.beschreibung, 400); return text ? [{ position: da(w.position) ?? '', text }] : []; }),
    rueckfragen: objekte(r.rueckfragen, 100).flatMap((f) => { const frage = txt(f.frage, 400); return frage ? [{ position: da(f.position) ?? '', frage, auswirkung: ganz(f.auswirkung_cent), erledigt: false }] : []; }),
  };
}

export const neuePosition = (id: string, p: Partial<Position> = {}): Position => ({
  id, block: 'Einzelbelege', datum: null, text: '', berechnung: '', betrag: 0, bonGesamt: null, pfand: null, konto: '', status: 'verrechnen', statusGrund: '', fiBelegAlt: '',
  nachweis: 'keiner', nachweisText: '', belegt: 0, seiten: [], vermerk: '', sicher: true, hinweis: '', ...p,
});
/** freie Kennung für eine von Hand ergänzte Position */
export const freieId = (l: Position[]) => { let n = l.length + 1; while (l.some((p) => p.id === `H${n}`)) n++; return `H${n}`; };

/** Text einfügen (ohne KI): je Zeile „[Datum] Text Betrag“, auch Spalten aus Excel; „Summe 12,50“ gilt als notierte Summe */
export function abrechnungAusText(text: string, o: { heute: string; vorbilder?: Vorbild[]; bisher?: Position[] }): Abrechnung | null {
  const block = 'Eingefügter Text';
  let notiert: number | null = null;
  const positionen: Position[] = [];
  for (const roh of text.split(/\r?\n/)) {
    let t = roh.replace(/[\t ]+/g, ' ').trim();
    if (!t) continue;
    let betrag: number | null = null;
    // Betrag steht am Ende, auch mit € – eine Datumsangabe am Ende („… 14.09.“) ist kein Betrag
    const b = /(?:^|\s)([-−–+]?\d[\d.]*(?:,\d{1,2})?)\s*(?:€|eur)?$/i.exec(t);
    if (b && !/^\d{1,2}\.\d{1,2}\.(\d{2,4})?$/.test(b[1])) {
      const v = betragLesen(b[1]);
      if (v !== null && !Number.isNaN(v)) { betrag = cent(v); t = t.slice(0, b.index).trim(); }
    }
    let datum: string | null = null;
    const d = /(?:^|\s)(\d{1,2}\.\s?\d{1,2}\.(?:\d{4}|\d{2})?|\d{4}-\d{2}-\d{2})(?=\s|,|$)/.exec(t);
    if (d) { datum = datumLesen(d[1], o.heute); if (datum) t = `${t.slice(0, d.index)} ${t.slice(d.index + d[0].length)}`.replace(/\s+/g, ' ').replace(/^[\s,;:–-]+|[\s,;:–-]+$/g, ''); }
    if (/^(gesamt)?(summe|gesamt|total)\b/i.test(t) && betrag !== null) { notiert = betrag; continue; }
    positionen.push(neuePosition(freieId([...(o.bisher ?? []), ...positionen]), { block, text: t.slice(0, 100), datum, betrag: betrag ?? 0, konto: kontoAusVorbild(t, o.vorbilder ?? []), nachweisText: 'eingefügter Text' }));
  }
  if (!positionen.length) return null;
  return { ...LEERE_ABRECHNUNG, positionen, summenzettel: notiert === null ? [] : [{ name: block, seite: null, notiert, enthaelt: positionen.map((p) => p.id), zuPosition: null }] };
}

export const anhaengen = (a: Abrechnung, b: Abrechnung): Abrechnung => ({
  positionen: [...a.positionen, ...b.positionen], summenzettel: [...a.summenzettel, ...b.summenzettel], unterpositionen: [...a.unterpositionen, ...b.unterpositionen],
  widersprueche: [...a.widersprueche, ...b.widersprueche], rueckfragen: [...a.rueckfragen, ...b.rueckfragen],
});

export interface SummenPruefung { name: string; notiert: number; gerechnet: number; fehler: number }
export interface Ergebnis {
  bloecke: { name: string; summe: number }[];
  lautBelegen: number; doppelt: number; zuVerrechnen: number;
  brutto: number; zuErstatten: number;
  /** null, solange kein gezählter Bestand angegeben ist */
  soll: number | null;
  /** Buchungen seit der Zählung ohne die Bankeinzahlung dieser Abrechnung */
  weitere: number;
  pruefungen: SummenPruefung[];
  /** Positionen, deren Unterpositionen eine andere Summe ergeben */
  unterSummen: { position: string; summe: number; differenz: number }[];
  konten: { konto: string; betrag: number; texte: string[] }[];
}

/** Berechnung nach Torstens Regeln, nur Cent */
export function rechnen(a: Abrechnung, e: Eingaben): Ergebnis {
  const pos = a.positionen;
  const je = (l: Position[]) => summe(l.map((p) => p.betrag));
  const lautBelegen = je(pos);
  const doppelt = je(pos.filter((p) => p.status === 'doppelt'));
  const zuVerrechnen = lautBelegen - doppelt;
  const bar = e.bar ?? 0;
  const bank = e.bank?.betrag ?? 0;
  // die gebuchte Einzahlung steckt schon in den Buchungen seit der Zählung und wird dort herausgerechnet
  const weitere = e.seitZaehlung + (e.bank?.nr && e.stichtag && e.bank.datum && e.bank.datum > e.stichtag ? bank : 0);
  const erstattung = e.verrechnet === false && e.erstattet ? zuVerrechnen : 0;
  const unter = (id: string) => a.unterpositionen.filter((u) => u.position === id);
  const konten: Ergebnis['konten'] = [];
  for (const p of pos) {
    if (p.status !== 'verrechnen') continue;
    const k = konten.find((x) => x.konto === p.konto);
    if (k) { k.betrag += p.betrag; k.texte.push(p.text); } else konten.push({ konto: p.konto, betrag: p.betrag, texte: [p.text] });
  }
  return {
    bloecke: [...new Set(pos.map((p) => p.block))].map((name) => ({ name, summe: je(pos.filter((p) => p.block === name)) })),
    lautBelegen, doppelt, zuVerrechnen,
    brutto: bar + (e.verrechnet ? zuVerrechnen : 0),
    zuErstatten: e.verrechnet === false && !e.erstattet ? zuVerrechnen : 0,
    soll: e.bestand === null ? null : e.bestand + weitere + bar - bank - erstattung,
    weitere,
    pruefungen: a.summenzettel.flatMap((s) => {
      if (s.notiert === null) return [];
      const teile = s.enthaelt.length ? pos.filter((p) => s.enthaelt.includes(p.id)).map((p) => p.betrag) : s.zuPosition ? unter(s.zuPosition).map((u) => u.betrag) : [];
      if (!teile.length) return [];
      return [{ name: s.name, notiert: s.notiert, gerechnet: summe(teile), fehler: s.notiert - summe(teile) }];
    }),
    unterSummen: pos.flatMap((p) => { const u = unter(p.id); const s = summe(u.map((x) => x.betrag)); return u.length ? [{ position: p.id, summe: s, differenz: p.betrag - s }] : []; }),
    konten: konten.sort((x, y) => x.konto.localeCompare(y.konto)),
  };
}

export interface OffenerPunkt { position: string | null; feld: 'status' | 'betrag' | 'lesbar' | 'konto' | 'text' | 'eingabe'; text: string }
/** was vor dem Buchen noch zu klären ist; leer = Buchen frei */
export function offenePunkte(a: Abrechnung, e: Eingaben): OffenerPunkt[] {
  const offen: OffenerPunkt[] = [];
  for (const p of a.positionen) {
    const was = `„${p.text || 'ohne Text'}“`;
    const neu = (feld: OffenerPunkt['feld'], text: string) => offen.push({ position: p.id, feld, text });
    if (!p.text.trim()) neu('text', `Text fehlt bei ${centEur(p.betrag)}`);
    if (p.status === 'unklar') neu('status', `${was}: verrechnen oder doppelt?`);
    if (p.betrag === 0) neu('betrag', `${was}: Betrag fehlt`);
    else if (!p.sicher) neu('lesbar', `${was}: mit dem Beleg vergleichen`);
    if (p.status !== 'doppelt' && !p.konto) neu('konto', `${was}: Konto fehlt`);
  }
  const ein = (text: string) => offen.push({ position: null, feld: 'eingabe', text });
  if (!a.positionen.length && !e.bar) ein('Es gibt nichts zu buchen');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.datum)) ein('Buchungsdatum fehlt');
  if (e.bar === null) ein('Bar übergebener Betrag fehlt (0,00 geht auch)');
  if (e.verrechnet === null) ein('Wurden die Ausgaben zusätzlich zum Bargeld verrechnet?');
  if (e.bank && !(e.bank.betrag > 0)) ein('Betrag der Bankeinzahlung fehlt');
  if (!e.bestaetigt) ein('Positionen mit den Belegen vergleichen und bestätigen');
  return offen;
}

export interface Buchungssatz { art: 'einnahme' | 'ausgabe' | 'bank'; text: string; betrag: number; positionen: { konto: string; betrag: number; text: string }[] }
/**
 * Buchungssätze aus Sicht der Kasse (+ Eingang, − Ausgang, Cent): Einnahme brutto, eine Buchung mit einer Zeile je Aufwandskonto,
 * Bankeinzahlung nur, wenn sie noch nicht gebucht ist. Ergeben die Aufwandszeilen nicht „Zu verrechnen“, wird abgebrochen.
 */
export function buchungenBilden(a: Abrechnung, e: Eingaben, k: { einnahme: string; bank: string }): Buchungssatz[] {
  const r = rechnen(a, e);
  const aus: Buchungssatz[] = [];
  if (r.brutto) aus.push({ art: 'einnahme', text: 'Clubhauseinnahmen', betrag: r.brutto, positionen: [{ konto: k.einnahme, betrag: r.brutto, text: '' }] });
  if (e.verrechnet || e.erstattet) {
    const zeilen = r.konten.filter((x) => x.betrag !== 0);
    if (summe(zeilen.map((x) => x.betrag)) !== r.zuVerrechnen) throw new Error('Die Aufwandszeilen ergeben nicht den Betrag „Zu verrechnen“.');
    if (zeilen.length) aus.push({ art: 'ausgabe', text: 'Clubhausabrechnung Auslagen', betrag: -r.zuVerrechnen,
      positionen: zeilen.map((x) => ({ konto: x.konto, betrag: -x.betrag, text: [...new Set(x.texte)].join(', ').slice(0, 60) })) });
  }
  if (e.bank && !e.bank.nr) aus.push({ art: 'bank', text: 'Bareinzahlung Bank', betrag: -e.bank.betrag, positionen: [{ konto: k.bank, betrag: -e.bank.betrag, text: '' }] });
  return aus;
}

const tag = (iso: string | null) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');
/** Beleg so nennen, wie ihn die FI-Belege zeigen: externe Belegnummer, ohne sie die interne */
export const belegText = (beleg: string | null | undefined, intern: string) => (beleg ? `FI-Beleg ${beleg}` : `FI-Beleg intern ${Number(intern)}`);

/** Notiz am Beleg und Kurzfazit im PDF, Aufbau nach Torstens Vorlage; leere Abschnitte entfallen */
export function notizBilden(a: Abrechnung, e: Eingaben): string {
  const r = rechnen(a, e);
  const was = (p: Position) => [p.text, tag(p.datum)].filter(Boolean).join(' ');
  const name = (id: string) => { const p = a.positionen.find((x) => x.id === id); return p ? `${p.text}: ` : ''; };
  const teile: string[] = [`Clubhausabrechnung ${[e.name.trim(), tag(e.datum)].filter(Boolean).join(', ')}`];
  teile.push(e.verrechnet
    ? `Einnahme ${centEur(r.brutto)} = ${centEur(e.bar ?? 0)} bar + ${centEur(r.zuVerrechnen)} verrechnete Ausgaben.`
    : `Einnahme ${centEur(e.bar ?? 0)} bar. ${e.erstattet ? 'Aus der Kasse erstattet' : 'Noch zu erstatten'}: ${centEur(r.zuVerrechnen)}.`);
  if (r.bloecke.length) {
    teile.push(`Ausgaben ${centEur(r.zuVerrechnen)} = ${r.bloecke.map((b) => `${b.name} ${centEur(b.summe)}`).join(' + ')}`
      + `${r.bloecke.length > 1 ? ` (zusammen ${centEur(r.lautBelegen)})` : ''}${r.doppelt ? ` abzüglich ${centEur(r.doppelt)} Doppelabrechnung` : ''}.`);
  }
  const korrigiert = [
    ...a.positionen.filter((p) => p.status === 'doppelt').map((p) => `- ${was(p)} (${centEur(p.betrag)}): schon abgerechnet${p.fiBelegAlt ? ` (${/beleg|seite|abrechnung/i.test(p.fiBelegAlt) ? p.fiBelegAlt : `FI-Beleg ${p.fiBelegAlt}`})` : ''}.`),
    ...r.pruefungen.filter((s) => s.fehler).map((s) => `- Additionsfehler ${s.name}: ${centEur(s.gerechnet)} statt ${centEur(s.notiert)}.`),
    ...a.positionen.filter((p) => p.bonGesamt !== null && p.bonGesamt !== p.betrag && p.status !== 'doppelt').map((p) => `- ${was(p)}, Bon über ${centEur(p.bonGesamt!)}: nur ${centEur(p.betrag)} Vereinsanteil.`),
  ];
  if (korrigiert.length) teile.push(['Abgezogen/korrigiert:', ...korrigiert].join('\n'));
  if (e.bank) {
    teile.push(`Bank: ${centEur(e.bank.betrag)}${e.bank.datum ? ` am ${tag(e.bank.datum)}` : ''} eingezahlt${e.bank.nr ? ` (${belegText(e.bank.beleg, e.bank.nr)})` : ''}.${r.soll !== null ? ` Sollbestand der Kasse danach: ${centEur(r.soll)}.` : ''}`);
  } else if (r.soll !== null) teile.push(`Sollbestand der Kasse danach: ${centEur(r.soll)}.`);
  const ohne = a.positionen.filter((p) => p.status !== 'doppelt' && (p.nachweis === 'keiner' || p.nachweis === 'teilweise'));
  if (ohne.length) teile.push(['Ohne Beleg:', ...ohne.map((p) => `- ${centEur(p.betrag - p.belegt || p.betrag)} ${was(p)}${p.nachweisText ? `: ${p.nachweisText}` : ''}`)].join('\n'));
  const offen = [...a.rueckfragen.filter((f) => !f.erledigt).map((f) => `- ${name(f.position)}${f.frage}`), ...a.widersprueche.map((w) => `- ${name(w.position)}${w.text}`)];
  if (offen.length) teile.push(['Offen:', ...offen].join('\n'));
  return teile.join('\n\n');
}
