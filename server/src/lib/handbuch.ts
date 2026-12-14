import fs from 'node:fs';
import path from 'node:path';

/**
 * Anwenderhandbuch (13.12.2026): Die Kapitel sind Textdateien im Repository (modules/<modul>/anwenderhandbuch/*.md) und werden
 * mit dem Portal ausgeliefert – das Handbuch hat damit immer den Stand der laufenden Version. Hier stehen das Format und das
 * Lesen der Dateien (ohne Datenbank, geprüft in server/test/handbuch.test.ts); Anzeige in der Hilfe (web/src/components/Handbuch.tsx),
 * Ausdruck als PDF in handbuch-pdf.ts. Beschreibung: docs/portal/anwenderhandbuch.md
 *
 * Format einer Kapiteldatei: Kopf zwischen zwei Zeilen „---“ (titel, teil, reihenfolge, apps, sichtbar, fuer, stand), danach Text mit
 * wenigen Zeichen: „## “/„### “ Überschrift, „1. “ Schritt, „- “ Aufzählung, „> “ Hinweis, „| a | b |“ Tabelle (erste Zeile =
 * Kopf), **fett**, [Text](kapitel:<id>) Verweis auf ein Kapitel, [Text](/pfad) Verweis auf eine App, die Skizze
 * „```ablauf“ … „```“ mit einer Zeile „Wer: Was“ je Schritt und (14.12.2026) ein Bildschirmfoto als eigene Zeile
 * „![Bildunterschrift](bilder/<name>.png)“ – PNG im Unterordner bilder/ des Kapitelordners, mit erfundenen Personen (das
 * Repository ist öffentlich). Die Anzeige baut daraus Elemente – HTML aus dem Text gibt es nicht.
 */
export interface Stueck { t: string; fett?: boolean; kapitel?: string; pfad?: string }
export type Zeile = Stueck[];
export type Block =
  | { art: 'titel'; stufe: 2 | 3; text: string }
  | { art: 'absatz'; z: Zeile }
  | { art: 'liste'; nummeriert: boolean; punkte: Zeile[] }
  | { art: 'hinweis'; z: Zeile }
  | { art: 'tabelle'; kopf: string[]; zeilen: Zeile[][] }
  | { art: 'ablauf'; schritte: { wer: string; was: string }[] }
  /** Bildschirmfoto: Datei im Ordner bilder/ des Moduls, Größe in Pixeln (für den Druck), Text = Bildunterschrift und Alternativtext */
  | { art: 'bild'; modul: string; datei: string; text: string; breite: number; hoehe: number };

/** Dateiname eines Bildes im Ordner bilder/: Kleinbuchstaben, Ziffern, Bindestrich, .png */
export const BILD_NAME = /^[a-z0-9][a-z0-9-]*\.png$/;
const BILD_ZEILE = /^!\[([^\]]*)\]\(bilder\/([^)\s]+)\)\s*$/;

/** Breite und Höhe eines PNG aus dem Dateikopf (IHDR) – null, wenn es kein PNG ist */
export function pngGroesse(b: Buffer): { breite: number; hoehe: number } | null {
  if (b.length < 24 || b.readUInt32BE(0) !== 0x89504e47 || b.toString('ascii', 12, 16) !== 'IHDR') return null;
  return { breite: b.readUInt32BE(16), hoehe: b.readUInt32BE(20) };
}

export interface KapitelKopf {
  /** <modul>-<dateiname ohne .md> */
  id: string;
  modul: string;
  titel: string;
  teil: number;
  reihenfolge: number;
  /** Apps (Portalpfade), zu denen das Kapitel gehört: Wer eine davon im Menü hat, sieht es; ohne App sehen es alle */
  apps: string[];
  /** nur sichtbar für, wer eine dieser Apps hat – ohne dass der Knopf „Hilfe“ dort dieses Kapitel öffnet (z. B. Anhang Technik für Admins) */
  sichtbar: string[];
  /** für wen, als Text („Mitglieder“) */
  fuer: string;
  /** Stand JJJJ-MM-TT */
  stand: string;
  /** Zwischenüberschriften – für das Inhaltsverzeichnis und die Suche */
  abschnitte: string[];
}
export interface Kapitel extends KapitelKopf { bloecke: Block[] }
export interface Teil { modul: string; nr: number; titel: string; text: string }
export interface Handbuch { titel: string; teile: Teil[]; kapitel: Kapitel[] }

const INLINE = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;

/** Text einer Zeile in Stücke: **fett**, [Text](kapitel:id), [Text](/pfad); alles andere bleibt Text */
export function stuecke(text: string): Zeile {
  const out: Zeile = [];
  let pos = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > pos) out.push({ t: text.slice(pos, m.index) });
    if (m[1] !== undefined) out.push({ t: m[1], fett: true });
    else if (m[3].startsWith('kapitel:')) out.push({ t: m[2], kapitel: m[3].slice(8) });
    else if (m[3].startsWith('/')) out.push({ t: m[2], pfad: m[3] });
    else out.push({ t: m[0] });
    pos = m.index + m[0].length;
  }
  if (pos < text.length) out.push({ t: text.slice(pos) });
  return out;
}
export const klartext = (z: Zeile) => z.map((s) => s.t).join('');

const zellen = (zeile: string) => zeile.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

/** Text eines Kapitels (ohne Kopf) in Blöcke */
export function bloeckeLesen(text: string): Block[] {
  const zeilen = text.replace(/\r/g, '').split('\n');
  const out: Block[] = [];
  let i = 0;
  const solange = (passt: (z: string) => boolean) => { const l: string[] = []; while (i < zeilen.length && passt(zeilen[i])) l.push(zeilen[i++]); return l; };
  while (i < zeilen.length) {
    const z = zeilen[i];
    if (!z.trim()) { i++; continue; }
    const titel = /^(#{2,3})\s+(.+)$/.exec(z);
    if (titel) { out.push({ art: 'titel', stufe: titel[1].length as 2 | 3, text: titel[2].trim() }); i++; continue; }
    const bild = BILD_ZEILE.exec(z.trim());
    if (bild) { out.push({ art: 'bild', modul: '', datei: bild[2], text: bild[1].trim(), breite: 0, hoehe: 0 }); i++; continue; }
    if (/^```ablauf\s*$/.test(z)) {
      i++;
      const l = solange((x) => !/^```\s*$/.test(x));
      i++;
      const schritte = l.filter((x) => x.trim()).map((x) => { const p = x.indexOf(':'); return p < 0 ? { wer: '', was: x.trim() } : { wer: x.slice(0, p).trim(), was: x.slice(p + 1).trim() }; });
      out.push({ art: 'ablauf', schritte });
      continue;
    }
    if (/^\d+\.\s+/.test(z)) { out.push({ art: 'liste', nummeriert: true, punkte: solange((x) => /^\d+\.\s+/.test(x)).map((x) => stuecke(x.replace(/^\d+\.\s+/, ''))) }); continue; }
    if (/^-\s+/.test(z)) { out.push({ art: 'liste', nummeriert: false, punkte: solange((x) => /^-\s+/.test(x)).map((x) => stuecke(x.replace(/^-\s+/, ''))) }); continue; }
    if (/^>\s?/.test(z)) { out.push({ art: 'hinweis', z: stuecke(solange((x) => /^>\s?/.test(x)).map((x) => x.replace(/^>\s?/, '').trim()).join(' ')) }); continue; }
    if (/^\|/.test(z)) {
      const l = solange((x) => /^\|/.test(x)).filter((x) => !/^\|[\s:|-]+\|?\s*$/.test(x));
      out.push({ art: 'tabelle', kopf: zellen(l[0] ?? ''), zeilen: l.slice(1).map((x) => zellen(x).map(stuecke)) });
      continue;
    }
    // Absatz: aufeinanderfolgende Textzeilen gehören zusammen
    const l = solange((x) => !!x.trim() && !/^(#{2,3}\s|\d+\.\s|-\s|>|\||```)/.test(x) && !BILD_ZEILE.test(x.trim()));
    out.push({ art: 'absatz', z: stuecke(l.map((x) => x.trim()).join(' ')) });
  }
  return out;
}

/** Kapiteldatei lesen: Kopf und Text. Wirft mit dem Dateinamen, wenn im Kopf etwas fehlt – das fällt im Test auf, nicht beim Anwender. */
export function kapitelLesen(modul: string, datei: string, inhalt: string): Kapitel {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(inhalt.replace(/\r/g, ''));
  if (!m) throw new Error(`${datei}: Kopf zwischen zwei Zeilen „---“ fehlt.`);
  const kopf = new Map<string, string>();
  for (const z of m[1].split('\n')) { const p = z.indexOf(':'); if (p > 0) kopf.set(z.slice(0, p).trim(), z.slice(p + 1).trim()); }
  const titel = kopf.get('titel') ?? '', teil = Number(kopf.get('teil')), stand = kopf.get('stand') ?? '';
  if (!titel) throw new Error(`${datei}: „titel“ fehlt.`);
  if (!Number.isInteger(teil) || teil < 1) throw new Error(`${datei}: „teil“ fehlt (Nummer des Teils aus inhalt.json).`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(stand)) throw new Error(`${datei}: „stand“ fehlt (JJJJ-MM-TT).`);
  const liste = (k: string) => (kopf.get(k) ?? '').split(',').map((a) => a.trim()).filter(Boolean);
  const apps = liste('apps'), sichtbar = liste('sichtbar');
  const falsch = [...apps, ...sichtbar].find((a) => !/^\/[\w\-/]+$/.test(a));
  if (falsch) throw new Error(`${datei}: „${falsch}“ ist kein Pfad einer App.`);
  const bloecke = bloeckeLesen(m[2]);
  return {
    id: `${modul}-${datei.replace(/\.md$/, '')}`, modul, titel, teil, reihenfolge: Number(kopf.get('reihenfolge') ?? 100) || 100, apps, sichtbar,
    fuer: kopf.get('fuer') ?? '', stand, abschnitte: bloecke.flatMap((b) => (b.art === 'titel' && b.stufe === 2 ? [b.text] : [])), bloecke,
  };
}

/** Handbuch eines Moduls aus seinem Ordner: inhalt.json ({ titel, teile: [{ nr, titel, text }] }) und je Kapitel eine .md-Datei */
export function ordnerLesen(modul: string, verzeichnis: string): Handbuch {
  const inhalt = JSON.parse(fs.readFileSync(path.join(verzeichnis, 'inhalt.json'), 'utf8')) as { titel?: string; teile?: { nr: number; titel: string; text?: string }[] };
  const teile = (inhalt.teile ?? []).map((t) => ({ modul, nr: t.nr, titel: t.titel, text: t.text ?? '' }));
  const kapitel = fs.readdirSync(verzeichnis).filter((d) => d.endsWith('.md')).sort()
    .map((d) => kapitelLesen(modul, d, fs.readFileSync(path.join(verzeichnis, d), 'utf8')));
  // Bilder: Datei muss im Ordner bilder/ liegen und ein PNG sein – fällt im Test auf, nicht beim Anwender
  for (const k of kapitel) {
    for (const b of k.bloecke) {
      if (b.art !== 'bild') continue;
      if (!BILD_NAME.test(b.datei)) throw new Error(`${k.id}: Bildname „${b.datei}“ – nur Kleinbuchstaben, Ziffern, Bindestrich und .png.`);
      const datei = path.join(verzeichnis, 'bilder', b.datei);
      if (!fs.existsSync(datei)) throw new Error(`${k.id}: Bild bilder/${b.datei} fehlt.`);
      const g = pngGroesse(fs.readFileSync(datei));
      if (!g) throw new Error(`${k.id}: bilder/${b.datei} ist kein PNG.`);
      Object.assign(b, { modul, ...g });
    }
  }
  for (const k of kapitel) if (!teile.some((t) => t.nr === k.teil)) throw new Error(`${k.id}: Teil ${k.teil} steht nicht in inhalt.json.`);
  return { titel: inhalt.titel ?? 'Anwenderhandbuch', teile, kapitel: sortiert(kapitel) };
}

export const sortiert = <T extends KapitelKopf>(kapitel: T[]): T[] =>
  [...kapitel].sort((a, b) => a.teil - b.teil || a.reihenfolge - b.reihenfolge || a.titel.localeCompare(b.titel, 'de'));

/** Handbücher mehrerer Module zu einem (Titel des ersten); Verweise auf Kapitel, die es nicht gibt, werden zu Text */
export function zusammen(buecher: Handbuch[]): Handbuch {
  const kapitel = buecher.flatMap((b) => b.kapitel);
  const ids = new Set(kapitel.map((k) => k.id));
  const bereinigt = (z: Zeile): Zeile => z.map((s) => (s.kapitel && !ids.has(s.kapitel) ? { t: s.t } : s));
  for (const k of kapitel) {
    k.bloecke = k.bloecke.map((b) => (b.art === 'absatz' || b.art === 'hinweis' ? { ...b, z: bereinigt(b.z) }
      : b.art === 'liste' ? { ...b, punkte: b.punkte.map(bereinigt) }
        : b.art === 'tabelle' ? { ...b, zeilen: b.zeilen.map((z) => z.map(bereinigt)) } : b));
  }
  return { titel: buecher[0]?.titel ?? 'Anwenderhandbuch', teile: buecher.flatMap((b) => b.teile), kapitel };
}

/** Verweise [Text](kapitel:id) eines Kapitels – der Test prüft, dass es die Ziele gibt */
export function verweise(k: Kapitel): string[] {
  const aus = (z: Zeile) => z.flatMap((s) => (s.kapitel ? [s.kapitel] : []));
  return k.bloecke.flatMap((b) => (b.art === 'absatz' || b.art === 'hinweis' ? aus(b.z) : b.art === 'liste' ? b.punkte.flatMap(aus)
    : b.art === 'tabelle' ? b.zeilen.flatMap((z) => z.flatMap(aus)) : []));
}

export const kopfVon = ({ bloecke: _b, ...kopf }: Kapitel): KapitelKopf => kopf;
