/**
 * Spielbericht aus Foto: erkannten Text (Tesseract, `bogen-lesen.ts`) oder die Antwort der optionalen KI in einen
 * Vorschlag für die Erfassungsmaske verwandeln – reine Logik ohne Datenbank.
 *
 * Grundregel wie bei den Euroflex-Belegen: eindeutig gelesen → übernehmen; mehrere Möglichkeiten → Hinweis mit
 * Kandidaten; nichts gefunden → Hinweis. Es wird nie geraten, und gesichert wird erst, wenn der Mensch geprüft hat.
 *
 * Zwei Bogenarten:
 *  - Erfassungsbogen aus dem Portal (`erfassungsbogen-pdf.ts`): Zeilen „E1“…„E6“, „D1“…„D3“ mit Melde-Positionen
 *    (Rang) und Satzergebnissen – nur Zahlen.
 *  - beliebiger Bogen mit Namen (z. B. Arbeitsbogen des Gegners): Abschnitte „Einzel“/„Doppel“, je Zeile Heim- und
 *    Gastspieler; die Namen werden gegen die Meldelisten beider Mannschaften abgeglichen (Nachname, auch mit einem
 *    Tippfehler; Vorname oder Kurzform wie „Alex“ für Alexander klärt gleiche Nachnamen). Beim Doppel steht der
 *    zweite Spieler oft in der Zeile darunter.
 *
 * Sätze: nur die Ziffern zählen. Tesseract liest den gedruckten Doppelpunkt oft als „.“ oder „1“ – deshalb darf eine
 * „1“ entfallen, wenn erst dann gültige Sätze herauskommen (6:0 bis 7:6, Match-Tiebreak bis 10 nur bei 1:1). Gibt es
 * mehrere gleich gute Lesarten, ist das Ergebnis unklar.
 */
import { formatAnpassen, satzSieger, tiebreakSieger, type SbDaten, type SbFormat, type SbSpieler } from './spielbericht-logik.js';

export interface ListenSpieler { rang: number; vorname: string; nachname: string; id_nr: string | null; mannschaft: number | null }
export interface Hinweis { bereich: string; text: string }
export interface Vorschlag {
  daten: SbDaten;
  hinweise: Hinweis[];
  erkannt: { einzel: number; doppel: number; spieler: number; saetze: number };
  quelle: 'texterkennung' | 'ki' | 'nuliga';
  /** gelesener Text (zum Nachsehen) */
  text: string;
}
type Satz = [number | null, number | null];

/** Vergleichsform: Kleinschrift ohne Umlaute, Akzente und Satzzeichen */
export const gleich = (s: string) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

function abstand(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 99;
  let vor = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const jetzt = [i];
    for (let j = 1; j <= b.length; j++) jetzt[j] = Math.min(vor[j] + 1, jetzt[j - 1] + 1, vor[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    vor = jetzt;
  }
  return vor[b.length];
}

// ---------------------------------------------------------------- Sätze

export interface SatzLesung { status: 'eindeutig' | 'unklar' | 'fehlt'; saetze: Satz[]; text: string }

/**
 * Satzergebnisse aus einer Ziffernfolge: zwei Sätze (2:0) oder zwei Sätze 1:1 plus Match-Tiebreak. Eine „1“ darf als
 * gelesener Doppelpunkt entfallen (höchstens drei). Die Lesart mit den wenigsten Auslassungen gewinnt.
 */
export function saetzeAusZiffern(text: string): SatzLesung {
  // „ı“ (i ohne Punkt) und „l“ liest Tesseract oft statt einer 1
  const z = text.replace(/[ıl]/g, '1').replace(/\D/g, '');
  const leer: Satz[] = [[null, null], [null, null], [null, null]];
  if (!z) return { status: 'fehlt', saetze: leer, text: '' };
  if (z.length > 14) return { status: 'unklar', saetze: leer, text: z };
  const loesungen = new Map<string, number>();
  const gueltig = (n: number[]) => {
    if (n.length !== 4 && n.length !== 6) return false;
    const s1 = satzSieger([n[0], n[1]]), s2 = satzSieger([n[2], n[3]]);
    if (!s1 || !s2) return false;
    if (n.length === 4) return s1 === s2;
    return s1 !== s2 && !!tiebreakSieger([n[4], n[5]]);
  };
  const suche = (i: number, n: number[], weg: number) => {
    if (weg > 3 || n.length > 6) return;
    if (i === z.length) {
      if (gueltig(n)) { const k = n.join(','); loesungen.set(k, Math.min(loesungen.get(k) ?? 99, weg)); }
      return;
    }
    if (z[i] === '1') suche(i + 1, n, weg + 1);
    if (n.length < 4) { if (Number(z[i]) <= 7) suche(i + 1, [...n, Number(z[i])], weg); return; }
    // Match-Tiebreak: ein- oder zweistellig
    suche(i + 1, [...n, Number(z[i])], weg);
    if (i + 1 < z.length && z[i] !== '0') suche(i + 2, [...n, Number(z.slice(i, i + 2))], weg);
  };
  suche(0, [], 0);
  if (!loesungen.size) return { status: 'unklar', saetze: leer, text: z };
  const min = Math.min(...loesungen.values());
  const beste = [...loesungen].filter(([, w]) => w === min).map(([k]) => k.split(',').map(Number));
  const satzListe = (n: number[]): Satz[] => [[n[0], n[1]], [n[2], n[3]], n.length === 6 ? [n[4], n[5]] : [null, null]];
  return { status: beste.length === 1 ? 'eindeutig' : 'unklar', saetze: satzListe(beste[0]), text: z };
}

// ---------------------------------------------------------------- Spieler

export interface Treffer { spieler: ListenSpieler; start: number; ende: number; punkte: number }
interface Wort { t: string; start: number; ende: number }

function woerter(zeile: string): Wort[] {
  const w: Wort[] = [];
  for (const m of zeile.matchAll(/[^\s|,;:/]+/g)) {
    const t = gleich(m[0]).replace(/\s+/g, '');
    if (t) w.push({ t, start: m.index!, ende: m.index! + m[0].length });
  }
  return w;
}

/** alle Fundstellen von Spielern einer Liste in einer Zeile (Nachname, ggf. mit Vorname davor oder dahinter) */
export function spielerInZeile(zeile: string, liste: ListenSpieler[]): Treffer[] {
  const w = woerter(zeile);
  const t: Treffer[] = [];
  for (const sp of liste) {
    const nn = gleich(sp.nachname).split(' ').filter(Boolean);
    const vn = gleich(sp.vorname).split(' ')[0] ?? '';
    if (!nn.length) continue;
    for (let i = 0; i + nn.length <= w.length; i++) {
      let p = 0;
      for (let k = 0; k < nn.length; k++) {
        const a = w[i + k].t, b = nn[k];
        if (a === b) p += 3;
        else if (b.length >= 5 && abstand(a, b) <= 1) p += 2;
        else { p = -1; break; }
      }
      if (p < 0) continue;
      let start = w[i].start, ende = w[i + nn.length - 1].ende;
      const vorname = (x?: Wort) => !!x && !!vn && x.t.length >= 2 && !/\d/.test(x.t) && (vn.startsWith(x.t) || x.t.startsWith(vn) || (vn.length >= 5 && abstand(x.t, vn) <= 1));
      // „Alex Groß“ bzw. „Gross Alexander“
      if (vorname(w[i - 1])) { p += 3; start = w[i - 1].start; }
      else if (vorname(w[i + nn.length])) { p += 3; ende = w[i + nn.length].ende; }
      t.push({ spieler: sp, start, ende, punkte: p });
    }
  }
  return t.sort((a, b) => a.start - b.start || b.punkte - a.punkte);
}

export interface Wahl { status: 'eindeutig' | 'unklar'; spieler: ListenSpieler; kandidaten: ListenSpieler[]; start: number; ende: number }
/** linkeste Fundstelle ab `ab`; gleich gute verschiedene Spieler an derselben Stelle → unklar */
function waehle(t: Treffer[], ab = 0): Wahl | null {
  const r = t.filter((x) => x.start >= ab);
  if (!r.length) return null;
  const start = r[0].start;
  // überlappende Fundstellen gehören zusammen (z. B. „Alex Groß“ und „Groß“)
  const hier = r.filter((x) => x.start < (r.find((y) => y.start === start)!.ende));
  const best = Math.max(...hier.map((x) => x.punkte));
  const top = hier.filter((x) => x.punkte === best);
  const versch = [...new Map(top.map((x) => [x.spieler.rang, x.spieler])).values()];
  const ende = Math.max(...top.map((x) => x.ende));
  return { status: versch.length === 1 ? 'eindeutig' : 'unklar', spieler: versch[0], kandidaten: versch, start, ende };
}

// ---------------------------------------------------------------- Zeilen

type Art = 'einzel' | 'doppel';
interface Roh {
  art: Art;
  heim: (Wahl | { status: 'fehlt'; text: string })[];
  gast: (Wahl | { status: 'fehlt'; text: string })[];
  saetze: SatzLesung;
}

const label = /^[^A-Za-z0-9]*([EeDd])\s?([1-6Il|])(?![A-Za-zÄÖÜäöü0-9])/;
const nr = (c: string) => (/[Il|]/.test(c) ? 1 : Number(c));

/** Zeile des Portal-Erfassungsbogens: Label, Positionen (Ränge), Ziffern der Sätze */
function bogenZeile(zeile: string, heim: ListenSpieler[], gast: ListenSpieler[]): { art: Art; nr: number; roh: Roh } | null {
  const m = label.exec(zeile);
  if (!m) return null;
  const art: Art = m[1].toLowerCase() === 'e' ? 'einzel' : 'doppel';
  const n = art === 'einzel' ? 1 : 2;
  const gruppen = zeile.slice(m[0].length).match(/\d+/g) ?? [];
  if (!gruppen.length) return { art, nr: nr(m[2]), roh: { art, heim: [], gast: [], saetze: saetzeAusZiffern('') } };
  const pos = gruppen.slice(0, 2 * n);
  const rang = (liste: ListenSpieler[], g: string | undefined) => {
    if (!g) return { status: 'fehlt' as const, text: '' };
    const sp = liste.find((x) => x.rang === Number(g));
    return sp ? { status: 'eindeutig' as const, spieler: sp, kandidaten: [sp], start: 0, ende: 0 } : { status: 'fehlt' as const, text: `Pos. ${g}` };
  };
  return {
    art, nr: nr(m[2]),
    roh: {
      art,
      heim: pos.slice(0, n).map((g) => rang(heim, g)),
      gast: pos.slice(n, 2 * n).map((g) => rang(gast, g)),
      saetze: saetzeAusZiffern(gruppen.slice(2 * n).join(' ')),
    },
  };
}

/** Zeilen mit Namen (beliebiger Bogen) */
function namenZeile(zeile: string, heim: ListenSpieler[], gast: ListenSpieler[]) {
  const h = waehle(spielerInZeile(zeile, heim));
  const g = waehle(spielerInZeile(zeile, gast), h ? h.ende : 0);
  if (!h && !g) return null;
  const ende = Math.max(h?.ende ?? 0, g?.ende ?? 0);
  return { h, g, saetze: saetzeAusZiffern(zeile.slice(ende)) };
}

export function zeilenLesen(text: string, heim: ListenSpieler[], gast: ListenSpieler[]): { einzel: Roh[]; doppel: Roh[]; beginn: string; ende: string } {
  const einzel: Roh[] = [], doppel: Roh[] = [];
  let abschnitt: Art = 'einzel';
  let beginn = '', ende = '';
  const zeit = (m: RegExpExecArray | null) => {
    if (!m) return '';
    const h = Number(m[1]), mi = Number(m[2]);
    return h <= 23 && mi <= 59 ? `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}` : '';
  };
  for (const zeile of text.split(/\r?\n/)) {
    if (!zeile.trim()) continue;
    beginn ||= zeit(/beginn\D{0,12}?(\d{1,2})\s*[:.]?\s*(\d{2})(?!\d)/i.exec(zeile));
    ende ||= zeit(/\bende\D{0,12}?(\d{1,2})\s*[:.]?\s*(\d{2})(?!\d)/i.exec(zeile));
    const b = bogenZeile(zeile, heim, gast);
    if (b) {
      const ziel = b.art === 'einzel' ? einzel : doppel;
      ziel[b.nr - 1] = b.roh;
      continue;
    }
    const n = namenZeile(zeile, heim, gast);
    if (!n) {
      // Abschnittsüberschrift am Zeilenanfang („EINZEL – Spieler …“); „6 Einzel / 3 Doppel“ im Kopf zählt nicht
      const ab = /^[^A-Za-zÄÖÜäöü0-9]*(einzel|doppel)/i.exec(zeile);
      if (ab) abschnitt = ab[1].toLowerCase() as Art;
      continue;
    }
    if (abschnitt === 'einzel') {
      einzel.push({ art: 'einzel', heim: n.h ? [n.h] : [], gast: n.g ? [n.g] : [], saetze: n.saetze });
      continue;
    }
    // Doppel: zweiter Spieler steht meist in der Zeile darunter (ohne Sätze)
    const akt = doppel[doppel.length - 1];
    const voll = !akt || akt.heim.length >= 2 || akt.gast.length >= 2 || (n.saetze.status !== 'fehlt' && akt.saetze.status !== 'fehlt');
    if (voll) doppel.push({ art: 'doppel', heim: n.h ? [n.h] : [], gast: n.g ? [n.g] : [], saetze: n.saetze });
    else {
      if (n.h) akt.heim.push(n.h);
      if (n.g) akt.gast.push(n.g);
      if (akt.saetze.status === 'fehlt') akt.saetze = n.saetze;
    }
  }
  return { einzel: einzel.map((r) => r ?? leer('einzel')), doppel: doppel.map((r) => r ?? leer('doppel')), beginn, ende };
}
const leer = (art: Art): Roh => ({ art, heim: [], gast: [], saetze: saetzeAusZiffern('') });

// ---------------------------------------------------------------- Vorschlag

const zuSb = (s: ListenSpieler): SbSpieler => ({
  rang: s.rang, name: `${s.vorname} ${s.nachname}`.replace(/\s+/g, ' ').trim(), id_nr: s.id_nr, mannschaft: s.mannschaft,
});
const nameText = (s: ListenSpieler) => `${s.rang} · ${s.vorname} ${s.nachname}`;

/**
 * Vorschlag aus gelesenen Zeilen: übernimmt nur, was eindeutig ist, in eine Kopie des aktuellen Berichts; alles andere
 * steht in den Hinweisen. Das Format (4er/6er) folgt der Zahl der gefundenen Zeilen.
 */
export function vorschlagErstellen(
  gelesen: { einzel: Roh[]; doppel: Roh[]; beginn: string; ende: string },
  aktuell: SbDaten, quelle: Vorschlag['quelle'], text: string,
): Vorschlag {
  const hinweise: Hinweis[] = [];
  const inhalt = (r: Roh) => r.heim.length + r.gast.length > 0 || r.saetze.status !== 'fehlt';
  const anzahl = (l: Roh[]) => l.reduce((n, r, i) => (inhalt(r) ? i + 1 : n), 0);
  const ne = anzahl(gelesen.einzel), nd = anzahl(gelesen.doppel);
  let format: SbFormat = aktuell.format;
  if (ne > 4 || nd > 2) format = '6er';
  else if (ne > 0) format = '4er';
  const d = formatAnpassen(structuredClone(aktuell), format);
  if (ne > 6) hinweise.push({ bereich: 'Einzel', text: `${ne} Einzelzeilen gelesen – höchstens 6 übernommen.` });
  if (nd > 3) hinweise.push({ bereich: 'Doppel', text: `${nd} Doppelzeilen gelesen – höchstens 3 übernommen.` });
  let spieler = 0, saetze = 0;

  const seite = (r: Roh, s: 'heim' | 'gast', bereich: string, ziel: (SbSpieler | null)[]) => {
    const wer = s === 'heim' ? 'Heim' : 'Gast';
    ziel.forEach((_, k) => {
      const w = r[s][k];
      const titel = `${bereich}, ${wer}${ziel.length > 1 ? ` Spieler ${k + 1}` : ''}`;
      if (!w) { if (inhalt(r)) hinweise.push({ bereich: titel, text: 'Spieler nicht erkannt – bitte wählen.' }); return; }
      if (w.status === 'fehlt') { hinweise.push({ bereich: titel, text: `${w.text || 'Spieler'} nicht in der Meldeliste – bitte wählen.` }); return; }
      if (w.status === 'unklar') { hinweise.push({ bereich: titel, text: `nicht eindeutig: ${w.kandidaten.map(nameText).join(' oder ')} – bitte wählen.` }); return; }
      ziel[k] = zuSb(w.spieler);
      spieler++;
    });
  };
  const uebernehmen = (art: Art, liste: Roh[], titel: string) => {
    liste.slice(0, d[art].length).forEach((r, i) => {
      if (!inhalt(r)) return;
      const m = d[art][i];
      const bereich = `${titel} ${i + 1}`;
      const a = [...m.a], b = [...m.b];
      seite(r, 'heim', bereich, a);
      seite(r, 'gast', bereich, b);
      m.a = a; m.b = b;
      if (r.saetze.status === 'eindeutig') { m.saetze = r.saetze.saetze; m.wertung = 'gespielt'; m.sieger = null; saetze++; }
      else if (r.saetze.status === 'unklar' && r.saetze.saetze[0][0] != null) {
        m.saetze = r.saetze.saetze; m.wertung = 'gespielt'; m.sieger = null;
        hinweise.push({ bereich, text: `Sätze unterschiedlich gelesen (${r.saetze.text}) – eingetragen ist ${r.saetze.saetze.filter((x) => x[0] != null).map((x) => `${x[0]}:${x[1]}`).join(' ')}, bitte mit dem Bogen vergleichen.` });
      } else if (r.saetze.status === 'unklar' && /oder/.test(r.saetze.text)) hinweise.push({ bereich, text: `Sätze unterschiedlich gelesen: ${r.saetze.text} – nichts eingetragen, bitte vom Bogen übernehmen.` });
      else if (r.saetze.status === 'unklar') hinweise.push({ bereich, text: `Sätze nicht lesbar („${r.saetze.text}“) – bitte eintragen (Aufgabe oder kampflos von Hand).` });
      else hinweise.push({ bereich, text: 'Keine Sätze gefunden – bitte eintragen.' });
    });
  };
  uebernehmen('einzel', gelesen.einzel, 'Einzel');
  uebernehmen('doppel', gelesen.doppel, 'Doppel');
  if (gelesen.beginn && !d.beginn) d.beginn = gelesen.beginn;
  if (gelesen.ende && !d.ende) d.ende = gelesen.ende;
  if (!ne && !nd) hinweise.unshift({ bereich: 'Foto', text: 'Keine Spielzeilen erkannt – Foto gerade, scharf und vollständig aufnehmen oder den Erfassungsbogen aus dem Portal verwenden.' });
  return { daten: d, hinweise, erkannt: { einzel: ne, doppel: nd, spieler, saetze }, quelle, text };
}

/** Vorschlag aus einem Tesseract-Text */
export function vorschlagAusText(text: string, heim: ListenSpieler[], gast: ListenSpieler[], aktuell: SbDaten): Vorschlag {
  return vorschlagAusTexten([text], heim, gast, aktuell);
}

type Gelesen = ReturnType<typeof zeilenLesen>;
/**
 * Mehrere Leseläufe desselben Fotos (verschiedene Vergrößerungen) je Zeile zusammenführen:
 *  - Spieler: eindeutige Funde nach Rang abzählen; widersprechen sich Läufe, wird der Spieler unklar.
 *  - Sätze: gültige Lesungen abzählen. Mindestens zwei gleiche und keine andere → eindeutig; nur eine → übernehmen,
 *    aber prüfen lassen; verschiedene gültige Lesungen → unklar (häufigste als Vorschlag, alle im Hinweis).
 */
export function laeufeZusammenfuehren(laeufe: Gelesen[]): Gelesen & { pruefen: Map<string, string> } {
  const pruefen = new Map<string, string>();
  const schl = (r: Roh) => new Set((['heim', 'gast'] as const).flatMap((s) => r[s].filter((w): w is Wahl => w.status === 'eindeutig').map((w) => `${s}:${w.spieler.rang}`)));
  const inhalt = (r: Roh) => r.heim.length + r.gast.length > 0 || r.saetze.status !== 'fehlt';

  const zeilen = (art: Art): Roh[] => {
    // gleiche Zeile in verschiedenen Läufen: gemeinsamer Spieler; ohne Spieler: gleiche Zeilennummer
    const gruppen: { rows: Roh[]; idx: number[]; laeufe: Set<number> }[] = [];
    laeufe.forEach((l, li) => l[art].forEach((r, i) => {
      if (!r || !inhalt(r)) return;
      const k = schl(r);
      let g = k.size ? gruppen.find((x) => !x.laeufe.has(li) && x.rows.some((y) => [...schl(y)].some((z) => k.has(z)))) : undefined;
      g ??= gruppen.find((x) => !x.laeufe.has(li) && x.idx.includes(i) && (!k.size || x.rows.every((y) => !schl(y).size)));
      if (!g) { g = { rows: [], idx: [], laeufe: new Set() }; gruppen.push(g); }
      g.rows.push(r); g.idx.push(i); g.laeufe.add(li);
    }));
    // so viele Zeilen, wie die meisten Läufe gefunden haben; Zeilen nur eines Laufs fallen dann weg
    const anzahl = laeufe.map((l) => l[art].filter((r) => r && inhalt(r)).length);
    const haeufig = [...new Set(anzahl)].sort((x, y) => anzahl.filter((n) => n === y).length - anzahl.filter((n) => n === x).length || y - x)[0] ?? 0;
    const mittel = (g: { idx: number[] }) => g.idx.reduce((x, y) => x + y, 0) / g.idx.length;
    const gewaehlt = [...gruppen].sort((x, y) => y.rows.length - x.rows.length || mittel(x) - mittel(y)).slice(0, Math.max(haeufig, 0))
      .sort((x, y) => mittel(x) - mittel(y));

    return gewaehlt.map((g, i) => {
      const titel = `${art === 'einzel' ? 'Einzel' : 'Doppel'} ${i + 1}`;
      const n = art === 'einzel' ? 1 : 2;
      const seite = (s: 'heim' | 'gast'): Roh['heim'] => {
        const zahl = new Map<number, { sp: ListenSpieler; n: number; pos: number }>();
        for (const r of g.rows) r[s].forEach((w, j) => {
          if (w.status !== 'eindeutig') return;
          const z = zahl.get(w.spieler.rang) ?? { sp: w.spieler, n: 0, pos: 0 };
          z.n++; z.pos += j; zahl.set(w.spieler.rang, z);
        });
        const sort = [...zahl.values()].sort((x, y) => y.n - x.n);
        const aus: Roh['heim'] = [];
        const sicher = sort.slice(0, n);
        // Gleichstand an der letzten Stelle: unklar statt raten
        const gleichauf = sort.length > n && sort[n].n === sort[n - 1].n;
        sicher.sort((x, y) => x.pos / x.n - y.pos / y.n).forEach((z, j) => {
          if (gleichauf && z === sort[n - 1]) {
            const kand = sort.filter((x) => x.n === sort[n - 1].n).map((x) => x.sp);
            aus[j] = { status: 'unklar', spieler: kand[0], kandidaten: kand, start: 0, ende: 0 };
          } else aus[j] = { status: 'eindeutig', spieler: z.sp, kandidaten: [z.sp], start: 0, ende: 0 };
        });
        // fehlende Plätze: unklare oder fehlende Funde eines Laufs
        for (let j = aus.length; j < n; j++) {
          const rest = g.rows.map((r) => r[s][j]).find((w) => w && w.status !== 'eindeutig');
          if (rest) aus.push(rest);
        }
        return aus;
      };
      const zaehl = new Map<string, { l: SatzLesung; n: number }>();
      for (const l of g.rows.map((r) => r.saetze).filter((x) => x.status === 'eindeutig')) {
        const k = l.saetze.map((x) => x.join(':')).join(' ');
        zaehl.set(k, { l, n: (zaehl.get(k)?.n ?? 0) + 1 });
      }
      const sortiert = [...zaehl.values()].sort((a2, b2) => b2.n - a2.n);
      const txt = (l: SatzLesung) => l.saetze.filter((x) => x[0] != null).map((x) => `${x[0]}:${x[1]}`).join(' ');
      let saetze: SatzLesung;
      if (sortiert.length > 1) {
        const leer2: Satz[] = [[null, null], [null, null], [null, null]];
        // klare Mehrheit → als Vorschlag eintragen; Gleichstand → nichts eintragen
        saetze = { status: 'unklar', saetze: sortiert[0].n > sortiert[1].n ? sortiert[0].l.saetze : leer2, text: sortiert.map((x) => `${txt(x.l)} (${x.n}×)`).join(' oder ') };
      } else if (sortiert.length === 1) {
        saetze = sortiert[0].l;
        if (sortiert[0].n === 1 && g.rows.length > 1) pruefen.set(titel, `Sätze ${txt(saetze)} nur in einem von ${laeufe.length} Leseläufen sicher erkannt – bitte prüfen.`);
      } else {
        saetze = g.rows.map((r) => r.saetze).find((x) => x.status === 'unklar') ?? g.rows[0].saetze;
      }
      return { art, heim: seite('heim'), gast: seite('gast'), saetze };
    });
  };
  return {
    einzel: zeilen('einzel'), doppel: zeilen('doppel'),
    beginn: laeufe.map((l) => l.beginn).find(Boolean) ?? '', ende: laeufe.map((l) => l.ende).find(Boolean) ?? '',
    pruefen,
  };
}

/** Vorschlag aus mehreren Tesseract-Läufen (`formularLesen`) */
export function vorschlagAusTexten(texte: string[], heim: ListenSpieler[], gast: ListenSpieler[], aktuell: SbDaten): Vorschlag {
  const z = laeufeZusammenfuehren(texte.map((t) => zeilenLesen(t, heim, gast)));
  const v = vorschlagErstellen(z, aktuell, 'texterkennung', texte[Math.floor(texte.length / 2)] ?? texte[0] ?? '');
  for (const [bereich, text] of z.pruefen) v.hinweise.push({ bereich, text });
  return v;
}

// ---------------------------------------------------------------- KI-Antwort

export interface KiZeile { heim?: (string | number | null)[]; gast?: (string | number | null)[]; saetze?: (number | null)[][] }
export interface KiAntwort { einzel?: KiZeile[]; doppel?: KiZeile[]; beginn?: string | null; ende?: string | null }

/**
 * Antwort der KI (Namen wie geschrieben oder Positionen als Zahl, Sätze als Zahlenpaare) → gleiche Zeilen wie aus
 * dem Text; Namen werden genauso gegen die Meldelisten geprüft, Sätze nach denselben Regeln.
 */
export function vorschlagAusKi(k: KiAntwort, heim: ListenSpieler[], gast: ListenSpieler[], aktuell: SbDaten, text: string): Vorschlag {
  const person = (v: string | number | null | undefined, liste: ListenSpieler[]): Roh['heim'][number] | null => {
    if (v == null || v === '') return null;
    if (typeof v === 'number' || /^\d{1,3}$/.test(String(v).trim())) {
      const sp = liste.find((x) => x.rang === Number(v));
      return sp ? { status: 'eindeutig', spieler: sp, kandidaten: [sp], start: 0, ende: 0 } : { status: 'fehlt', text: `Pos. ${v}` };
    }
    const w = waehle(spielerInZeile(String(v), liste));
    return w ?? { status: 'fehlt', text: String(v).slice(0, 60) };
  };
  const zeile = (z: KiZeile, art: Art): Roh => {
    const s = (z.saetze ?? []).filter((x) => Array.isArray(x) && x.length === 2 && x.every((n) => n == null || Number.isInteger(n)));
    const ziffern = s.filter((x) => x[0] != null && x[1] != null).map((x) => `${x[0]} ${x[1]}`).join(' ');
    // die KI liefert Paare – trotzdem dieselbe Prüfung; Ziffern einzeln, damit 10:8 nicht zerfällt
    const lesung = ziffern ? paarLesung(s as [number | null, number | null][]) : saetzeAusZiffern('');
    return {
      art,
      heim: (z.heim ?? []).map((v) => person(v, heim)).filter((x): x is NonNullable<typeof x> => !!x),
      gast: (z.gast ?? []).map((v) => person(v, gast)).filter((x): x is NonNullable<typeof x> => !!x),
      saetze: lesung,
    };
  };
  const zeit = (v: string | null | undefined) => (v && /^\d{1,2}:\d{2}$/.test(v.trim()) ? v.trim().padStart(5, '0') : '');
  return vorschlagErstellen({
    einzel: (k.einzel ?? []).map((z) => zeile(z, 'einzel')),
    doppel: (k.doppel ?? []).map((z) => zeile(z, 'doppel')),
    beginn: zeit(k.beginn), ende: zeit(k.ende),
  }, aktuell, 'ki', text);
}

/** Sätze als fertige Paare prüfen (KI) */
function paarLesung(p: [number | null, number | null][]): SatzLesung {
  const voll = p.filter((x): x is [number, number] => x[0] != null && x[1] != null);
  const text = voll.map((x) => `${x[0]}:${x[1]}`).join(' ');
  const s: Satz[] = [voll[0] ?? [null, null], voll[1] ?? [null, null], voll[2] ?? [null, null]];
  const s1 = voll[0] && satzSieger(voll[0]), s2 = voll[1] && satzSieger(voll[1]);
  const ok = !!s1 && !!s2 && (voll.length === 2 ? s1 === s2 : voll.length === 3 && s1 !== s2 && !!tiebreakSieger(voll[2]));
  return { status: ok ? 'eindeutig' : 'unklar', saetze: s, text };
}
