/**
 * Handschriftliche Auslagenzettel in die manuelle Buchung übernehmen (28.12.2026) – Regeln ohne Datenbank und ohne KI, gemeinsam
 * für Server (fi/zettel.ts) und Oberfläche (web/fi/ZettelDialog.tsx).
 *
 *  - Ein Dokument enthält Einzelzettel (werden gebucht) und Summenzettel (nur Kontrolle, werden nie gebucht).
 *  - Je Zettel wird die Summe der Positionen mit der geschriebenen Summe verglichen; passt eine zweite Lesart, wird sie vorgeschlagen.
 *  - Gebucht wird hier nichts: Ergebnis sind Zeilen für den Dialog „Manuelle Buchung“, dort prüft und bucht der Kassenwart.
 */
import { betragLesen, betragText, runden } from '../../../../server/src/zahlen.js';

export type ZettelArt = 'einzel' | 'summe';
export interface ZettelZeile {
  id: string;
  text: string;
  /** JJJJ-MM-TT, null = kein Datum auf dem Zettel */
  datum: string | null;
  betrag: number | null;
  /** wird übernommen; false = gestrichen, ohne Betrag, Zwischensumme oder von Hand entfernt */
  dabei: boolean;
  /** Grund, warum die Zeile nicht übernommen wurde */
  grund: string;
  /** schlecht lesbar: muss bestätigt oder geändert werden */
  offen: boolean;
  /** weitere mögliche Lesarten des Betrags */
  alternativen: number[];
  hinweis: string;
  /** vorgeschlagenes Gegenkonto, '' = keins */
  konto: string;
  /** Zeile eines Summenzettels ohne Einzelzettel: ausdrücklich nicht buchen */
  nichtBuchen?: boolean;
}
export interface Zettel {
  id: string;
  art: ZettelArt;
  titel: string;
  /** Fundstelle, z. B. „Seite 2“ */
  stelle: string;
  /** auf dem Zettel geschriebene Summe */
  summe: number | null;
  zeilen: ZettelZeile[];
  /** verbleibende Differenz zur geschriebenen Summe ausdrücklich hingenommen; gilt nur für genau diesen Betrag */
  differenzOk: number | null;
}

/** Antwort der KI (Schema siehe fi/zettel.ts) – alles ungeprüft */
export interface KiZettel {
  dokument?: unknown; seite?: unknown; art?: unknown; titel?: unknown; summe?: unknown;
  zeilen?: { text?: unknown; datum?: unknown; betrag?: unknown; status?: unknown; alternativen?: unknown; hinweis?: unknown; konto?: unknown }[];
}
/** frühere Buchung an der Kasse, für den Vorschlag des Gegenkontos */
export interface Vorbild { text: string; konto: string }

const txt = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const zahl = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1_000_000 ? runden(v) : null);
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

const GRUND: Record<string, string> = { gestrichen: 'durchgestrichen', ohne_betrag: 'ohne Betrag', zwischensumme: 'Zwischensumme' };

/** Antwort der KI prüfen und in Zettel umsetzen: unbekannte Konten fallen weg, unleserliche Beträge bleiben offen */
export function zettelBereinigen(roh: unknown, o: { heute: string; konten: ReadonlySet<string>; vorbilder: Vorbild[]; dokumente?: number }): Zettel[] {
  const liste = Array.isArray((roh as { zettel?: unknown } | null)?.zettel) ? (roh as { zettel: KiZettel[] }).zettel : [];
  const zettel: Zettel[] = [];
  for (const z of liste.slice(0, 60)) {
    if (!z || typeof z !== 'object') continue;
    const n = zettel.length + 1;
    const zeilen = (Array.isArray(z.zeilen) ? z.zeilen : []).slice(0, 200).filter((x) => x && typeof x === 'object').map((x, i): ZettelZeile => {
      const text = txt(x.text, 60);
      const betrag = zahl(x.betrag);
      const status = typeof x.status === 'string' ? x.status : 'ok';
      const alternativen = [...new Set((Array.isArray(x.alternativen) ? x.alternativen : []).map(zahl).filter((a): a is number => a !== null && a !== betrag))].slice(0, 5);
      const grund = GRUND[status] ?? '';
      const vorgabe = txt(x.konto, 10);
      return {
        id: `${n}-${i + 1}`, text, datum: datumLesen(x.datum, o.heute), betrag, dabei: !grund, grund,
        offen: !grund && (status !== 'ok' || betrag === null || betrag === 0 || alternativen.length > 0),
        alternativen, hinweis: txt(x.hinweis, 160),
        konto: kontoAusVorbild(text, o.vorbilder) || (o.konten.has(vorgabe) ? vorgabe : ''),
      };
    }).filter((x) => x.text || x.betrag !== null);
    const summe = zahl(z.summe);
    if (!zeilen.length && summe === null) continue;
    const seite = Number.isInteger(z.seite) && (z.seite as number) > 0 ? `Seite ${z.seite}` : '';
    const dok = (o.dokumente ?? 1) > 1 && Number.isInteger(z.dokument) ? `Dokument ${z.dokument}` : '';
    zettel.push({ id: `z${n}`, art: z.art === 'summe' ? 'summe' : 'einzel', titel: txt(z.titel, 40) || `Zettel ${n}`, stelle: [dok, seite].filter(Boolean).join(', '), summe, zeilen, differenzOk: null });
  }
  return zettel;
}

/** Text einfügen (ohne KI): je Zeile „[Datum] Text Betrag“, auch Spalten aus Excel; „Summe 12,50“ gilt als geschriebene Summe */
export function zettelAusText(text: string, o: { heute: string; vorbilder?: Vorbild[]; id?: string; titel?: string }): Zettel | null {
  const id = o.id ?? 't1';
  let summe: number | null = null;
  const zeilen: ZettelZeile[] = [];
  for (const roh of text.split(/\r?\n/)) {
    let t = roh.replace(/[\t ]+/g, ' ').trim();
    if (!t) continue;
    let betrag: number | null = null;
    // Betrag steht am Ende, auch mit € – eine Datumsangabe am Ende („… 14.09.“) ist kein Betrag
    const b = /(?:^|\s)([-−–+]?\d[\d.]*(?:,\d{1,2})?)\s*(?:€|eur)?$/i.exec(t);
    if (b && !/^\d{1,2}\.\d{1,2}\.(\d{2,4})?$/.test(b[1])) {
      const v = betragLesen(b[1]);
      if (v !== null && !Number.isNaN(v)) { betrag = v; t = t.slice(0, b.index).trim(); }
    }
    let datum: string | null = null;
    const d = /(?:^|\s)(\d{1,2}\.\s?\d{1,2}\.(?:\d{4}|\d{2})?|\d{4}-\d{2}-\d{2})(?=\s|,|$)/.exec(t);
    if (d) { datum = datumLesen(d[1], o.heute); if (datum) t = `${t.slice(0, d.index)} ${t.slice(d.index + d[0].length)}`.replace(/\s+/g, ' ').replace(/^[\s,;:–-]+|[\s,;:–-]+$/g, ''); }
    if (/^(gesamt)?(summe|gesamt|total)\b/i.test(t) && betrag !== null) { summe = betrag; continue; }
    zeilen.push({ id: `${id}-${zeilen.length + 1}`, text: t.slice(0, 60), datum, betrag, dabei: betrag !== null, grund: betrag === null ? 'ohne Betrag' : '', offen: betrag === 0,
      alternativen: [], hinweis: '', konto: kontoAusVorbild(t, o.vorbilder ?? []) });
  }
  return zeilen.length ? { id, art: 'einzel', titel: o.titel ?? 'Eingefügter Text', stelle: '', summe, zeilen, differenzOk: null } : null;
}

/** weitere Zettel anhängen: eigene Kennungen, Namen ohne Titel („Zettel 1“) laufen weiter */
export function zettelAnhaengen(bisher: Zettel[], neu: Zettel[]): Zettel[] {
  const basis = bisher.reduce((m, z) => Math.max(m, Number(/^z(\d+)$/.exec(z.id)?.[1] ?? 0)), 0);
  return [...bisher, ...neu.map((z, i): Zettel => {
    const n = basis + i + 1;
    return { ...z, id: `z${n}`, titel: /^Zettel \d+$/.test(z.titel) ? `Zettel ${bisher.length + i + 1}` : z.titel, zeilen: z.zeilen.map((x, j) => ({ ...x, id: `${n}-${j + 1}` })) };
  })];
}

/** Betrag vom Summenzettel, zu dem kein Einzelzettel vorliegt, als eigene Auslage aufnehmen */
export const zettelAusSumme = (x: ZettelZeile): Zettel => ({ id: 'z1', art: 'einzel', titel: 'Auslage lt. Summenzettel', stelle: '', summe: null, differenzOk: null,
  zeilen: [{ ...x, text: x.text || 'Auslage lt. Summenzettel', offen: false, alternativen: [], hinweis: 'Kein Einzelzettel dabei', nichtBuchen: undefined }] });

export const positionen = (z: Zettel) => z.zeilen.filter((x) => x.dabei);
export const zettelSumme = (z: Zettel) => runden(positionen(z).reduce((s, x) => s + (x.betrag ?? 0), 0));
/** geschriebene Summe − Summe der Positionen; null = keine Summe auf dem Zettel */
export const differenz = (z: Zettel) => (z.summe === null ? null : runden(z.summe - zettelSumme(z)));

/** Lesart, mit der die Zettelsumme stimmt – nur wenn es genau eine gibt */
export function lesartVorschlag(z: Zettel): { zeile: string; betrag: number } | null {
  const d = differenz(z);
  if (!d) return null;
  const pos = positionen(z);
  const treffer = pos.flatMap((x) => x.alternativen.filter((a) => runden(a - (x.betrag ?? 0)) === d).map((a) => ({ zeile: x.id, betrag: a })));
  if (treffer.length === 1) return treffer[0];
  // genau ein Betrag war nicht lesbar: er ergibt sich aus der Summe
  const leer = pos.filter((x) => x.betrag === null);
  return !treffer.length && leer.length === 1 && d > 0 ? { zeile: leer[0].id, betrag: d } : null;
}

export interface SummenTreffer { zettel: string; zeile: string; betrag: number; einzel: string | null }
/** Beträge der Summenzettel den Einzelzetteln zuordnen, jeder Einzelzettel höchstens einmal */
export function summenAbgleich(zettel: Zettel[]): { treffer: SummenTreffer[]; ohneSumme: string[] } {
  const einzel = zettel.filter((z) => z.art === 'einzel');
  const frei = new Set(einzel.map((z) => z.id));
  const treffer: SummenTreffer[] = [];
  for (const s of zettel.filter((z) => z.art === 'summe')) {
    for (const x of positionen(s)) {
      if (x.betrag === null) continue;
      const passend = einzel.find((z) => frei.has(z.id) && z.summe === x.betrag) ?? einzel.find((z) => frei.has(z.id) && zettelSumme(z) === x.betrag);
      if (passend) frei.delete(passend.id);
      treffer.push({ zettel: s.id, zeile: x.id, betrag: x.betrag, einzel: passend?.id ?? null });
    }
  }
  return { treffer, ohneSumme: treffer.length ? [...frei] : [] };
}

/** was vor dem Übernehmen noch zu klären ist */
export function offeneStellen(zettel: Zettel[]): { zettel: string; zeile: string | null; text: string }[] {
  const offen: { zettel: string; zeile: string | null; text: string }[] = [];
  const { treffer } = summenAbgleich(zettel);
  for (const z of zettel) {
    for (const x of positionen(z)) {
      if (x.betrag === null || x.betrag === 0) offen.push({ zettel: z.id, zeile: x.id, text: `${z.titel}: Betrag fehlt bei „${x.text || 'Zeile ohne Text'}“` });
      else if (x.offen) offen.push({ zettel: z.id, zeile: x.id, text: `${z.titel}: „${x.text}“ prüfen` });
      else if (z.art === 'einzel' && !x.text.trim()) offen.push({ zettel: z.id, zeile: x.id, text: `${z.titel}: Text fehlt bei ${betragText(x.betrag)} €` });
    }
    const d = differenz(z);
    if (d && z.differenzOk !== d) offen.push({ zettel: z.id, zeile: null, text: `${z.titel}: ${betragText(Math.abs(d))} € Differenz zur Summe auf dem Zettel` });
  }
  for (const t of treffer) {
    const zeile = zettel.find((z) => z.id === t.zettel)!.zeilen.find((x) => x.id === t.zeile)!;
    if (!t.einzel && !zeile.nichtBuchen) offen.push({ zettel: t.zettel, zeile: t.zeile, text: `${betragText(t.betrag)} € vom Summenzettel: kein Einzelzettel dabei` });
  }
  return offen;
}

export interface ZettelBuchung { datum: string; text: string; notiz: string; positionen: { konto: string; betrag: number; text: string }[] }
const kurzDatum = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;

/** Buchungen für den Dialog „Manuelle Buchung“: Auslagen negativ, dazu auf Wunsch die Clubhauseinnahme über dieselbe Summe */
export function buchungenBilden(zettel: Zettel[], o: {
  je: 'zettel' | 'zeile'; datum: string;
  /** Clubhauseinnahme mit anlegen: Konto und zusätzlich bar abgegebener Betrag */
  einnahme: { konto: string; bar: number } | null;
}): ZettelBuchung[] {
  const aus: ZettelBuchung[] = [];
  let summe = 0;
  const einzel = zettel.filter((z) => z.art === 'einzel' && positionen(z).length);
  for (const z of einzel) {
    const pos = positionen(z);
    summe += zettelSumme(z);
    if (o.je === 'zeile') {
      for (const x of pos) aus.push({ datum: x.datum ?? o.datum, text: x.text.slice(0, 60), notiz: '', positionen: [{ konto: x.konto, betrag: -(x.betrag ?? 0), text: '' }] });
      continue;
    }
    // Datum der Zeile bleibt im Text sichtbar, weil der ganze Zettel ein Buchungsdatum bekommt
    const mitDatum = (x: ZettelZeile) => (x.datum ? `${x.text.slice(0, 53)} ${kurzDatum(x.datum)}` : x.text).trim();
    aus.push({ datum: o.datum, text: (pos.length === 1 ? mitDatum(pos[0]) : `Auslagen ${z.titel}`).slice(0, 60), notiz: '',
      positionen: pos.map((x) => ({ konto: x.konto, betrag: -(x.betrag ?? 0), text: pos.length === 1 ? '' : mitDatum(x) })) });
  }
  const gesamt = runden(summe + (o.einnahme?.bar ?? 0));
  if (o.einnahme && gesamt > 0) {
    aus.push({ datum: o.datum, text: 'Clubhauseinnahmen', positionen: [{ konto: o.einnahme.konto, betrag: gesamt, text: '' }],
      notiz: `Verrechnung mit ${einzel.length === 1 ? 'einem Auslagenzettel' : `${einzel.length} Auslagenzetteln`} (${betragText(runden(summe))} €)${o.einnahme.bar ? `, zusätzlich bar ${betragText(o.einnahme.bar)} €` : ''}` });
  }
  return aus;
}
