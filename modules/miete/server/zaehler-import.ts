import { inflateRawSync } from 'node:zlib';
import { zahlLesen } from '../../../server/src/zahlen.js';

/**
 * Import von Zählerständen (20.12.2026): CSV-Dateien – einzeln oder in ZIP-Archiven – z. B. aus dem Export der
 * Energy-Tracker-App („gas sls - Zählerstände.csv“: `Datum;Zählerstand;Beschreibung`, Datum `JJJJ-MM-TT hh:mm:ss`,
 * Dezimalkomma). Je Datei ein Zähler (Name aus dem Dateinamen), je Zeile eine Ablesung. Reine Logik ohne Datenbank.
 */

export interface Datei { name: string; daten: Buffer }
export interface Zeile { datum: string; zeit: string; stand: number; notiz: string | null }
export interface ImportZaehler {
  /** Name aus dem Dateinamen, z. B. „gas sls“ */
  name: string;
  art: 'strom' | 'waerme' | 'wasser' | 'gas' | 'sonstig';
  masseinheit: string;
  /** je Tag eine Ablesung (bei mehreren am selben Tag die spätere), nach Datum aufsteigend */
  ablesungen: { datum: string; stand: number; notiz: string | null }[];
  dateien: string[];
  /** Ablesungen, die wegen eines späteren Werts am selben Tag entfallen */
  doppelt: { datum: string; stand: number; genommen: number }[];
  /** gleiche Datei mehrfach (Datum und Stand identisch) */
  gleich: number;
  /** fallender Stand gegenüber der vorigen Ablesung (Zählerwechsel oder Tippfehler) */
  fallend: { datum: string; vorher: number; stand: number }[];
  fehler: string[];
}

/** Dateien eines ZIP-Archivs (nur „stored“ und „deflate“), Namen ohne Ordner und als NFC */
export function zipLesen(buf: Buffer): Datei[] {
  // Ende des zentralen Verzeichnisses von hinten suchen
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Keine gültige ZIP-Datei.');
  const anzahl = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out: Datei[] = [];
  for (let n = 0; n < anzahl; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('ZIP-Verzeichnis beschädigt.');
    const methode = buf.readUInt16LE(p + 10);
    const groesse = buf.readUInt32LE(p + 20);
    const roh = buf.readUInt32LE(p + 24);
    const lName = buf.readUInt16LE(p + 28), lExtra = buf.readUInt16LE(p + 30), lKomm = buf.readUInt16LE(p + 32);
    const lokal = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + lName).toString('utf8').normalize('NFC');
    p += 46 + lName + lExtra + lKomm;
    if (name.endsWith('/') || /(^|\/)__MACOSX\//.test(name) || /(^|\/)\._/.test(name)) continue;
    if (roh > 20 * 1024 * 1024) throw new Error(`${name}: zu groß.`);
    const start = lokal + 30 + buf.readUInt16LE(lokal + 26) + buf.readUInt16LE(lokal + 28);
    const teil = buf.subarray(start, start + groesse);
    const daten = methode === 0 ? Buffer.from(teil) : methode === 8 ? inflateRawSync(teil) : null;
    if (!daten) throw new Error(`${name}: Packverfahren ${methode} wird nicht unterstützt.`);
    out.push({ name: name.split('/').pop()!, daten });
  }
  return out;
}

/** ZIPs auspacken, CSVs behalten */
export function csvDateien(dateien: Datei[]): Datei[] {
  return dateien.flatMap((d) => (d.daten.subarray(0, 4).readUInt32LE(0) === 0x04034b50 ? zipLesen(d.daten) : [d]))
    .filter((d) => /\.(csv|txt)$/i.test(d.name));
}

/** Zählername aus dem Dateinamen: „gas sls - Zählerstände.csv“ → „gas sls“ */
export function zaehlerName(datei: string): string {
  return datei.normalize('NFC').replace(/\.(csv|txt)$/i, '').replace(/\s*-\s*Zählerstände$/i, '').trim();
}

/** Art und Einheit aus dem Namen raten (änderbar in der Vorschau) */
export function artRaten(name: string): { art: ImportZaehler['art']; masseinheit: string } {
  const n = name.toLowerCase();
  if (/gas/.test(n)) return { art: 'gas', masseinheit: 'm³' };
  if (/wasser/.test(n)) return { art: 'wasser', masseinheit: 'm³' };
  if (/wärme|waerme|heiz/.test(n) && !/strom|pumpe/.test(n)) return { art: 'waerme', masseinheit: 'kWh' };
  if (/strom|pv|einspeis|wärmepumpe/.test(n)) return { art: 'strom', masseinheit: 'kWh' };
  return { art: 'sonstig', masseinheit: 'kWh' };
}

/** Zählerstand: mit Komma deutsch (zahlLesen, „1.234,5“), ohne Komma ist ein Punkt immer Dezimalzeichen („8298.993“) */
const zahl = (s: string) => {
  const t = s.trim().replace(/\s/g, '');
  if (t.includes(',')) return zahlLesen(t) ?? NaN;
  return t === '' || !/^-?\d+(\.\d+)?$/.test(t) ? NaN : Number(t);
};

/** Zeilen einer CSV: Datum (JJJJ-MM-TT oder TT.MM.JJJJ, Uhrzeit optional), Stand, Beschreibung */
export function csvLesen(text: string): { zeilen: Zeile[]; fehler: string[] } {
  const zeilen: Zeile[] = [];
  const fehler: string[] = [];
  const t = text.replace(/^\uFEFF/, '');
  const lines = t.split(/\r?\n/).filter((l) => l.trim());
  const trenner = (lines[0] ?? '').includes(';') ? ';' : (lines[0] ?? '').includes('\t') ? '\t' : ',';
  lines.forEach((l, i) => {
    const [d, s, ...rest] = l.split(trenner).map((x) => x.trim().replace(/^"|"$/g, ''));
    if (i === 0 && !/\d/.test(d ?? '')) return; // Kopfzeile
    const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2})?))?/.exec(d ?? '');
    const de = /^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}:\d{2}(?::\d{2})?))?/.exec(d ?? '');
    const datum = iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : de ? `${de[3]}-${de[2].padStart(2, '0')}-${de[1].padStart(2, '0')}` : null;
    const zeit = (iso?.[4] ?? de?.[4] ?? '00:00:00').padStart(8, '0');
    const stand = zahl(s ?? '');
    if (!datum || !Number.isFinite(stand)) { fehler.push(`Zeile ${i + 1} nicht lesbar: ${l.slice(0, 80)}`); return; }
    zeilen.push({ datum, zeit, stand, notiz: rest.join(trenner).trim() || null });
  });
  return { zeilen, fehler };
}

/** Dateien nach Zähler zusammenführen (gleicher Name in mehreren ZIPs = ein Zähler), je Tag die späteste Ablesung */
export function zaehlerAusDateien(dateien: Datei[]): ImportZaehler[] {
  const gruppen = new Map<string, { anzeige: string; dateien: string[]; zeilen: Zeile[]; fehler: string[] }>();
  for (const d of csvDateien(dateien)) {
    const anzeige = zaehlerName(d.name);
    const key = anzeige.toLowerCase();
    const g = gruppen.get(key) ?? { anzeige, dateien: [], zeilen: [], fehler: [] };
    const { zeilen, fehler } = csvLesen(d.daten.toString('utf8'));
    g.dateien.push(d.name.normalize('NFC'));
    g.zeilen.push(...zeilen);
    g.fehler.push(...fehler.map((f) => `${d.name}: ${f}`));
    gruppen.set(key, g);
  }
  return [...gruppen.values()].map((g) => {
    const sortiert = [...g.zeilen].sort((a, b) => `${a.datum} ${a.zeit}`.localeCompare(`${b.datum} ${b.zeit}`));
    let gleich = 0;
    const jeTag = new Map<string, Zeile[]>();
    for (const z of sortiert) {
      const tag = jeTag.get(z.datum) ?? [];
      if (tag.some((x) => x.zeit === z.zeit && x.stand === z.stand)) { gleich++; continue; }
      tag.push(z);
      jeTag.set(z.datum, tag);
    }
    const doppelt: ImportZaehler['doppelt'] = [];
    const ablesungen = [...jeTag.entries()].map(([datum, zs]) => {
      const letzte = zs[zs.length - 1];
      for (const x of zs.slice(0, -1)) if (x.stand !== letzte.stand) doppelt.push({ datum, stand: x.stand, genommen: letzte.stand });
      return { datum, stand: letzte.stand, notiz: letzte.notiz };
    });
    const fallend: ImportZaehler['fallend'] = [];
    ablesungen.forEach((a, i) => { if (i && a.stand < ablesungen[i - 1].stand) fallend.push({ datum: a.datum, vorher: ablesungen[i - 1].stand, stand: a.stand }); });
    return { name: g.anzeige, ...artRaten(g.anzeige), ablesungen, dateien: g.dateien, doppelt, gleich, fallend, fehler: g.fehler };
  }).sort((a, b) => a.name.localeCompare(b.name, 'de'));
}
