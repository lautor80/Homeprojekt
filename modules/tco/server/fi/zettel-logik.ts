/**
 * Handschriftliche Auslagenzettel in die manuelle Buchung übernehmen (28.12.2026) – Regeln ohne Datenbank und ohne KI, gemeinsam
 * für Server (fi/zettel.ts) und Oberfläche (web/fi/ZettelDialog.tsx).
 *
 *  - Ein Dokument enthält Einzelzettel (werden gebucht) und Summenzettel (nur Kontrolle, werden nie gebucht).
 *  - Je Zettel wird die Summe der Positionen mit der geschriebenen Summe verglichen; passt eine zweite Lesart, wird sie vorgeschlagen.
 *  - Zeilen ohne Betrag, aber mit Anzahl (Strichliste, „4x“) werden ausgerechnet: mit dem Einzelpreis vom Zettel, sonst mit der
 *    Preisliste des Clubhauses zum Datum der Zeile. Stimmt damit die Zettelsumme, gilt der Betrag als geprüft.
 *  - Nach dem Buchen entsteht daraus die Kassenaufstellung im Vereinslayout (fi/zettel-aufstellung.ts).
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
  /** Stückzahl bzw. Zahl der Striche, wenn auf dem Zettel statt eines Betrags gezählt wurde */
  anzahl?: number | null;
  /** Betrag steht nicht auf dem Zettel, sondern ist Anzahl × Einzelpreis – woher der Preis kommt, steht im Hinweis */
  berechnet?: boolean;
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
  zeilen?: { text?: unknown; datum?: unknown; betrag?: unknown; status?: unknown; alternativen?: unknown; hinweis?: unknown; konto?: unknown; anzahl?: unknown; einzelpreis?: unknown }[];
}
/** frühere Buchung an der Kasse, für den Vorschlag des Gegenkontos */
export interface Vorbild { text: string; konto: string }
/** Zeile der Clubhaus-Preisliste mit Gültigkeit (JJJJ-MM-TT), für Zeilen ohne Betrag */
export interface Preis { text: string; preis: number; ab: string; bis: string }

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

/**
 * Preis aus der Preisliste zum Stichtag: das Produkt mit den meisten gemeinsamen Wörtern. Passen mehrere gleich gut zu
 * verschiedenen Preisen, gibt es keinen Vorschlag – dann lieber nachfragen als raten.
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

const anzahlText = (n: number) => String(n).replace('.', ',');

const GRUND: Record<string, string> = { gestrichen: 'durchgestrichen', ohne_betrag: 'ohne Betrag', zwischensumme: 'Zwischensumme' };

/** Antwort der KI prüfen und in Zettel umsetzen: unbekannte Konten fallen weg, unleserliche Beträge bleiben offen */
export function zettelBereinigen(roh: unknown, o: { heute: string; konten: ReadonlySet<string>; vorbilder: Vorbild[]; dokumente?: number; preise?: Preis[] }): Zettel[] {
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
      const datum = datumLesen(x.datum, o.heute);
      const konto = kontoAusVorbild(text, o.vorbilder) || (o.konten.has(vorgabe) ? vorgabe : '');
      const anzahl = zahl(x.anzahl);
      const zeile: ZettelZeile = {
        id: `${n}-${i + 1}`, text, datum, betrag, dabei: !grund, grund,
        offen: !grund && (status !== 'ok' || betrag === null || betrag === 0 || alternativen.length > 0),
        alternativen, hinweis: txt(x.hinweis, 160), konto,
      };
      if (status !== 'ohne_betrag' || betrag !== null || anzahl === null || anzahl <= 0) return zeile;
      // gezählt statt gerechnet: Preis vom Zettel, sonst aus der Preisliste zum Datum der Zeile
      const vomZettel = zahl(x.einzelpreis);
      const liste = vomZettel !== null && vomZettel > 0 ? null : preisAusListe(text, datum ?? o.heute, o.preise ?? []);
      const preis = vomZettel !== null && vomZettel > 0 ? vomZettel : liste?.preis ?? null;
      if (preis === null) return { ...zeile, anzahl, hinweis: [zeile.hinweis, `${anzahlText(anzahl)} Stück, kein Preis auf dem Zettel und keiner in der Preisliste gefunden`].filter(Boolean).join(' · ').slice(0, 200) };
      const herkunft = liste ? `laut Preisliste (${liste.produkt})` : 'Preis vom Zettel';
      return { ...zeile, anzahl, betrag: runden(anzahl * preis), dabei: true, grund: '', offen: true, berechnet: true,
        hinweis: [`${anzahlText(anzahl)} × ${betragText(preis)} € ${herkunft}`, zeile.hinweis].filter(Boolean).join(' · ').slice(0, 200) };
    }).filter((x) => x.text || x.betrag !== null);
    const summe = zahl(z.summe);
    // die Zettelsumme bestätigt die ausgerechneten Beträge – dann muss niemand mehr nachsehen
    if (summe !== null && zeilen.some((x) => x.berechnet) && runden(zeilen.filter((x) => x.dabei).reduce((s, x) => s + (x.betrag ?? 0), 0)) === summe) {
      for (const x of zeilen) if (x.berechnet && x.alternativen.length === 0) x.offen = false;
    }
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

/** nicht übernommene Zeilen eines Zettels – sie stehen aufklappbar bei ihrem Zettel */
export const nichtUebernommen = (z: Zettel) => z.zeilen.filter((x) => !x.dabei);

/** wozu eine nicht übernommene Zeile gehören könnte – als Hinweis, entschieden wird von Hand */
export function koennteGehoeren(z: Zettel, x: ZettelZeile): string {
  if (x.grund === 'Zwischensumme') {
    if (x.betrag === null) return 'rechnet nur andere Zeilen zusammen';
    const pos = z.zeilen.filter((y) => y.dabei && y.betrag !== null);
    const bis = z.zeilen.indexOf(x);
    const davor = runden(z.zeilen.slice(0, bis).filter((y) => y.dabei).reduce((s, y) => s + (y.betrag ?? 0), 0));
    if (pos.length && davor === x.betrag) return 'ist die Summe der Zeilen darüber';
    return z.art === 'summe' ? 'Zwischenstand der Zusammenrechnung, kein eigener Betrag' : 'rechnet nur andere Zeilen zusammen';
  }
  if (x.grund === 'durchgestrichen') return 'auf dem Zettel gestrichen';
  if (x.grund === 'von Hand entfernt') return 'von dir herausgenommen';
  const d = differenz(z);
  const ohne = z.zeilen.filter((y) => !y.dabei && y.betrag === null && y.grund === 'ohne Betrag');
  if (d !== null && d > 0 && x.betrag === null) {
    return ohne.length === 1 ? `könnte die fehlenden ${betragText(d)} € zur Zettelsumme sein` : `gehört vermutlich zu den fehlenden ${betragText(d)} € der Zettelsumme (${ohne.length} Zeilen ohne Betrag)`;
  }
  if (x.betrag === null) return z.summe === null ? 'kein Betrag und keine Summe auf dem Zettel' : 'die Zettelsumme stimmt auch ohne diese Zeile';
  return '';
}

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

/** `einzel` ist der Zettel, zu dem der Betrag gehört: ein Einzelzettel oder ein weiterer Summenzettel (Zwischenaufstellung) */
export interface SummenTreffer { zettel: string; zeile: string; betrag: number; einzel: string | null }
const gesamt = (z: Zettel) => z.summe ?? zettelSumme(z);
/**
 * Beträge der Summenzettel zuordnen: je Summenzettel jeder Zettel höchstens einmal. Ein Betrag kann auch die Summe eines anderen
 * Summenzettels sein („Vorstandssitzungen gem. Aufstellung“). Derselbe Einzelzettel darf auf mehreren Summenzetteln stehen –
 * wer zweimal zusammenrechnet, hat nicht zweimal ausgegeben.
 */
export function summenAbgleich(zettel: Zettel[]): { treffer: SummenTreffer[]; ohneSumme: string[] } {
  const einzel = zettel.filter((z) => z.art === 'einzel');
  const summen = zettel.filter((z) => z.art === 'summe');
  const erfasst = new Set<string>();
  const treffer: SummenTreffer[] = [];
  for (const s of summen) {
    const frei = new Set(zettel.filter((z) => z !== s).map((z) => z.id));
    const kann = (z: Zettel) => frei.has(z.id);
    for (const x of positionen(s)) {
      if (x.betrag === null) continue;
      const passend = einzel.find((z) => kann(z) && z.summe === x.betrag) ?? einzel.find((z) => kann(z) && zettelSumme(z) === x.betrag)
        ?? summen.find((z) => kann(z) && positionen(z).length > 0 && gesamt(z) === x.betrag);
      if (passend) { frei.delete(passend.id); erfasst.add(passend.id); }
      treffer.push({ zettel: s.id, zeile: x.id, betrag: x.betrag, einzel: passend?.id ?? null });
    }
  }
  return { treffer, ohneSumme: treffer.length ? einzel.filter((z) => !erfasst.has(z.id)).map((z) => z.id) : [] };
}

/**
 * Gruppen für die Aufstellung: Einzelzettel, die ein Summenzettel zusammenrechnet, dessen Summe wiederum auf einem anderen
 * Summenzettel steht, gehören zusammen (Einzelzettel → Titel der Zwischenaufstellung).
 */
export function zettelGruppen(zettel: Zettel[]): Map<string, string> {
  const { treffer } = summenAbgleich(zettel);
  const art = new Map(zettel.map((z) => [z.id, z]));
  const gruppen = new Map<string, string>();
  for (const t of treffer) {
    const zwischen = t.einzel ? art.get(t.einzel) : null;
    if (zwischen?.art !== 'summe') continue;
    for (const m of treffer) if (m.zettel === zwischen.id && m.einzel && art.get(m.einzel)?.art === 'einzel' && !gruppen.has(m.einzel)) gruppen.set(m.einzel, zwischen.titel);
  }
  return gruppen;
}

/** was vor dem Übernehmen noch zu klären ist */
export function offeneStellen(zettel: Zettel[]): { zettel: string; zeile: string | null; text: string }[] {
  const offen: { zettel: string; zeile: string | null; text: string }[] = [];
  const { treffer } = summenAbgleich(zettel);
  for (const z of zettel) {
    for (const x of positionen(z)) {
      if (x.betrag === null || x.betrag === 0) offen.push({ zettel: z.id, zeile: x.id, text: `${z.titel}: Betrag fehlt bei „${x.text || 'Zeile ohne Text'}“` });
      else if (x.offen) offen.push({ zettel: z.id, zeile: x.id, text: `${z.titel}: „${x.text}“ ${x.berechnet ? `mit ${betragText(x.betrag)} € ausgerechnet, bitte prüfen` : 'prüfen'}` });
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

export interface ZettelBuchung {
  datum: string; text: string; notiz: string; positionen: { konto: string; betrag: number; text: string }[];
  /** Zwischenaufstellung, zu der der Zettel gehört – in der Kassenaufstellung eine gemeinsame Zeile; '' = keine */
  gruppe: string;
}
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
  const gruppen = zettelGruppen(zettel);
  for (const z of einzel) {
    const pos = positionen(z);
    const gruppe = gruppen.get(z.id) ?? '';
    summe += zettelSumme(z);
    if (o.je === 'zeile') {
      for (const x of pos) aus.push({ datum: x.datum ?? o.datum, text: x.text.slice(0, 60), notiz: '', gruppe, positionen: [{ konto: x.konto, betrag: -(x.betrag ?? 0), text: '' }] });
      continue;
    }
    // Datum der Zeile bleibt im Text sichtbar, weil der ganze Zettel ein Buchungsdatum bekommt
    const mitDatum = (x: ZettelZeile) => (x.datum ? `${x.text.slice(0, 53)} ${kurzDatum(x.datum)}` : x.text).trim();
    aus.push({ datum: o.datum, text: (pos.length === 1 ? mitDatum(pos[0]) : `Auslagen ${z.titel}`).slice(0, 60), notiz: '', gruppe,
      positionen: pos.map((x) => ({ konto: x.konto, betrag: -(x.betrag ?? 0), text: pos.length === 1 ? '' : mitDatum(x) })) });
  }
  const gesamt = runden(summe + (o.einnahme?.bar ?? 0));
  if (o.einnahme && gesamt > 0) {
    aus.push({ datum: o.datum, text: 'Clubhauseinnahmen', gruppe: '', positionen: [{ konto: o.einnahme.konto, betrag: gesamt, text: '' }],
      notiz: `Verrechnung mit ${einzel.length === 1 ? 'einem Auslagenzettel' : `${einzel.length} Auslagenzetteln`} (${betragText(runden(summe))} €)${o.einnahme.bar ? `, zusätzlich bar ${betragText(o.einnahme.bar)} €` : ''}` });
  }
  return aus;
}
