/**
 * Fotografierte oder gescannte Auszüge der Volks- und Raiffeisenbanken (Bank 1 Saar; docs/tco/kontoauszuege.md).
 * Eingabe sind die Textstellen der lokalen Texterkennung mit ihrer Lage im Foto. Daraus entsteht derselbe Text, den das PDF der
 * Bank enthält – gelesen wird er von `auszugLesen`, es gibt also nur eine Auswertung.
 *
 * Geraten wird nicht: Auf jeder Seite muss alter Stand + Zeilen = neuer Stand sein (Kontostand oder Übertrag), und die Seiten
 * müssen aneinander anschließen. So steht auch fest, welche Seite neu zu lesen oder neu zu fotografieren ist.
 */
import type { BildZeile } from '../../../../server/src/zaehlerfoto.js';
import { auszugLesen, type Auszug } from './auszug-lesen.js';
import { ibanAus, ibanGueltig, type Lesung } from './auszug-foto.js';

interface Wort { t: string; links: number; rechts: number; y: number; h: number }
/** Zeile, zu der rechts ein Betrag gehört */
interface Posten { art: 'start' | 'ende' | 'buchung' | 'anlage' | 'summe'; y: number; text: string; tage: string[]; betrag: string; cent: number; /** S/H nicht gelesen – entscheidet die Rechnung */ ohneZeichen: boolean }
interface Seite {
  seite: number; nummer: string | null; konto: string | null; blatt: number | null; iban: string | null;
  /** Inhalt von oben nach unten: Posten, Text der Buchung oder Überschrift einer Anlage */
  inhalt: (Posten | { art: 'text' | 'titel'; y: number; text: string })[];
  /** jede Zeile hat genau einen Betrag */
  vollstaendig: boolean; geht: boolean; tageFolgen: boolean; nurAnlage: boolean;
}

const BETRAG = /^\D{0,2}(\d{1,3}(?:[.,]\d{3})*[.,]\d{2})\s*([HS])?$/;
const TAGE = /^(\d\d)[.,:]? ?(\d\d)[.,:]? ?(\d\d)[.,:]? ?(\d\d)[.,:]? *(\D.*)$/;
const KOPFZEILE = /^(Bu.?Tag|W[eo]rt|Vorgang)\b/i;
const mittel = (l: number[]) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)] ?? 0;
const cent = (s: string) => Number(s.replace(/[.,]/g, ''));
const euro = (c: number) => `${Math.floor(Math.abs(c) / 100).toString().replace(/\B(?=(\d{3})+$)/g, '.')},${String(Math.abs(c) % 100).padStart(2, '0')} ${c < 0 ? 'S' : 'H'}`;
const tagGueltig = (t: string, m: string) => Number(t) >= 1 && Number(t) <= 31 && Number(m) >= 1 && Number(m) <= 12;

/** Ist das eine Seite aus einem Auszug der Volks- und Raiffeisenbanken? */
export const istBankSeite = (zeilen: BildZeile[]) => zeilen.some((z) => /^Bu.?Tag\b/i.test(z.text)) || zeilen.some((z) => /(Kontostandvom|bertrag(auf|von)(Seite|Blatt))/i.test(z.text.replace(/\s/g, '')));

/**
 * Der Texterkennung fehlen Umlaute, manchmal auch Leerzeichen, und sie verwechselt O mit 0 und l mit 1. `tesseract` liest Beträge auf
 * Fotos schlechter, kann aber das: Stimmen in einer Zeile alle Zeichen bis auf diese Verwechslungen überein, gilt dessen Schreibweise,
 * sonst wortweise. Reine Zahlen bleiben, wie sie sind.
 */
export function mitUmlauten(t: string, vorlage: string): string {
  const flach = (s: string) => s.replace(/ß/g, 'B').normalize('NFD').replace(/[\u0300-\u036f\s]/g, '').replace(/[oO]/g, '0').replace(/[lI|]/g, '1');
  const zahl = (s: string) => /^[\d.,:/-]+$/.test(s);
  const zeilen = vorlage.split('\n').map((z) => z.trim().replace(/\s+/g, ' ')).filter(Boolean);
  const gleich = zeilen.find((z) => z.length > 3 && flach(z) === flach(t));
  if (gleich) {
    const roh = t.replace(/\s/g, '');
    let n = 0;
    return gleich.split(' ').map((w) => { const da = roh.slice(n, n += w.length); return zahl(da) ? da : w; }).join(' ');
  }
  const worte = new Map(zeilen.flatMap((z) => z.split(' ')).filter((w) => /[a-zäöüß]{2}/i.test(w)).map((w) => [flach(w), w]));
  return t.split(' ').map((w) => (zahl(w) ? w : worte.get(flach(w)) ?? w)).join(' ');
}

/** Vorgang der Bank ohne Lesefehler („Abschluss 1t.An1age 2 PN:905“, „EINR. -LASTSCHRIFT“) */
function vorgang(t: string): string {
  const a = /^Abschluss.*?An[l1I]age ?(\d+)/.exec(t);
  return a ? `Abschluss lt. Anlage ${a[1]}` : t.replace(/ ?PN ?:.*$/, '').replace(/\. ?- ?/g, '.-');
}

function seiteLesen({ seite, zeilen, text: vorlage = '' }: Lesung): Seite {
  const breit = zeilen.filter((z) => z.b > 6 * z.h);
  const h = mittel(breit.map((z) => z.h));
  // gewölbtes oder schräges Blatt: Die Neigung ist oben anders als unten, also die der nächsten breiten Zeilen nehmen
  const neigung = (y: number) => mittel([...breit].sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y)).slice(0, 7).map((z) => z.neigung ?? 0));
  const links = Math.min(...zeilen.filter((z) => /^Bu.?Tag\b/i.test(z.text) || TAGE.test(z.text)).map((z) => z.x - z.b / 2));
  const w: Wort[] = zeilen.filter((z) => z.b > 1.5 * z.h || z.x - z.b / 2 > links).map((z) => ({
    t: z.text.replace(/[。、]/g, '.').replace(/：/g, ':').replace(/，/g, ', ').replace(/（/g, '(').replace(/）/g, ')').trim(), links: z.x - z.b / 2, rechts: z.x + z.b / 2, y: z.y - neigung(z.y) * (z.x - links), h: z.h,
  }));
  const kopfY = Math.max(...w.filter((x) => KOPFZEILE.test(x.t) && Math.abs(x.links - links) < 20 * h).map((x) => x.y).filter((y, _, l) => y < Math.min(...l) + 2 * h), -Infinity);
  const ganz = w.filter((x) => x.y < kopfY).map((x) => x.t).join('\n');
  const nummer = /(\d{1,3}) ?\/ ?(20\d\d)\b/.exec(ganz), blatt = /(\d{1,2}) ?von ?\d/i.exec(ganz) ?? (/\bvon ?\d/i.test(ganz) ? /^(\d{1,2})$/m.exec(ganz) : null);
  const konto = /Kontonummer ?(\d{5,10})\b/i.exec(ganz)?.[1] ?? null, blz = /BLZ ?(\d{3} ?\d{3} ?\d{2})/.exec(ganz)?.[1].replace(/ /g, '');
  const gelesen = /DE ?[\dO]{2}(?: ?[\dO]){18}/.exec(ganz)?.[0].replace(/ /g, '').replace(/O/g, '0');
  const iban = gelesen && ibanGueltig(gelesen) ? gelesen : blz && konto ? ibanAus(blz, konto) : null;

  const unten = w.filter((x) => x.y > kopfY + 0.5 * h);
  // Beträge stehen in zwei Spalten ganz rechts (Soll, Haben); Zahlen weiter links gehören zum Text
  const zahlen = unten.filter((x) => BETRAG.test(x.t));
  const rand = Math.max(...zahlen.map((x) => x.rechts), links);
  const spalte = zahlen.filter((x) => x.rechts > rand - 0.16 * (rand - links)).sort((a, b) => a.y - b.y);
  const textRand = Math.min(...spalte.map((x) => x.links), Infinity);
  const reihen: Wort[][] = [];
  for (const x of unten.filter((q) => q.links < textRand && !spalte.includes(q)).sort((a, b) => a.y - b.y)) {
    const r = reihen.at(-1);
    if (r && x.y - mittel(r.map((q) => q.y)) < 0.5 * h) r.push(x); else reihen.push([x]);
  }
  const inhalt: Seite['inhalt'] = [];
  let fertig = false, anlage = false;
  for (const r of reihen) {
    r.sort((a, b) => a.links - b.links);
    const t = r.map((x) => x.t).join(' '), eng = t.replace(/\s/g, ''), y = r[0].y;
    const posten = (art: Posten['art'], text: string, tage: string[] = []) => inhalt.push({ art, y, text, tage, betrag: '', cent: 0, ohneZeichen: false });
    if (fertig) break;
    const d = /Kontostandvom(\d\d)[.,]?(\d\d)[.,]?(\d{4})/i.exec(eng), tage = TAGE.exec(t);
    if (/^Anlage\d+$/.test(eng)) { inhalt.push({ art: 'titel', y, text: eng.slice(6) }); anlage = true; }
    else if (/bertragauf/i.test(eng)) { posten('ende', ''); fertig = true; }
    else if (/bertragvon/i.test(eng)) posten('start', '');
    else if (d && /neu/i.test(eng)) { posten('ende', `${d[1]}.${d[2]}.${d[3]}`); fertig = true; }
    else if (d) posten('start', `${d[1]}.${d[2]}.${d[3]}`);
    else if (/SummeAbschlussposten/i.test(eng)) posten('summe', '');
    else if (anlage && /bis\d\d[.,]\d\d\.?$/.test(eng)) {
      const n = r.find((x, i) => i > 0 && /^\d{1,5}$/.test(x.t));
      posten('anlage', mitUmlauten(r.filter((x) => x !== n && !/^bis ?\d/.test(x.t)).map((x) => x.t).join(' '), vorlage), [n?.t ?? '', /bis(\d\d)[.,](\d\d)\.?$/.exec(eng)!.slice(1).join('.')]);
    } else if (tage && r[0].links < links + 2 * h) posten('buchung', vorgang(mitUmlauten(tage[5].trim(), vorlage)), tage.slice(1, 5));
    else if (r[0].links > links + 3 * h) inhalt.push({ art: 'text', y, text: mitUmlauten(t, vorlage) });
  }
  const p = inhalt.filter((x): x is Posten => 'cent' in x);
  // Beträge von oben nach unten den Zeilen zuordnen – auf gewölbtem Papier liegen sie bis zu einer halben Zeile höher oder tiefer
  const betraege = spalte.filter((x) => !p.length || x.y < p.at(-1)!.y + 1.5 * h);
  let vollstaendig = p.length === betraege.length && p.every((x, i) => Math.abs(x.y - betraege[i].y) < 1.5 * h);
  if (vollstaendig) for (const [i, x] of p.entries()) {
    const m = BETRAG.exec(betraege[i].t)!;
    x.cent = (m[2] === 'S' ? -1 : 1) * cent(m[1]); x.ohneZeichen = !m[2];
  }
  const buchungen = p.filter((x) => x.art === 'buchung');
  if (buchungen.some((x) => !tagGueltig(x.tage[0], x.tage[1]) || !tagGueltig(x.tage[2], x.tage[3]))) vollstaendig = false;
  const start = p.find((x) => x.art === 'start'), ende = p.find((x) => x.art === 'ende');
  let geht = vollstaendig && (!buchungen.length && !start && !ende);
  if (vollstaendig && start && ende) {
    // fehlt S oder H, muss es genau eine Möglichkeit geben, mit der die Rechnung aufgeht
    const offen = [start, ende, ...buchungen].filter((x) => x.ohneZeichen), loesungen: number[] = [];
    const rest = () => start.cent + buchungen.reduce((s, x) => s + x.cent, 0) - ende.cent;
    const setzen = (m: number) => offen.forEach((x, n) => { x.cent = (m & (1 << n) ? -1 : 1) * Math.abs(x.cent); });
    if (offen.length <= 6) for (let m = 0; m < 2 ** offen.length; m++) { setzen(m); if (rest() === 0) loesungen.push(m); }
    geht = loesungen.length === 1;
    if (geht) setzen(loesungen[0]);
  }
  // Buchungstage laufen aufwärts (höchstens ein Jahreswechsel) – sonst ist wohl ein Tag falsch gelesen
  const folge = buchungen.map((x) => `${x.tage[1]}${x.tage[0]}`);
  return {
    seite, nummer: nummer ? `${Number(nummer[1])}/${nummer[2]}` : null, konto, blatt: blatt ? Number(blatt[1]) : null, iban, inhalt, vollstaendig, geht,
    nurAnlage: inhalt.some((x) => x.art === 'titel') && !buchungen.length && !start && !ende,
    tageFolgen: folge.filter((x, i) => i > 0 && x < folge[i - 1]).length <= 1,
  };
}

/** Seite so schreiben, wie sie im PDF der Bank steht */
function alsText(s: Seite, kopf: { nummer: string; iban: string }, n: number): string {
  const zeilen = [`   Kontoauszug   Nr. ${kopf.nummer}`, `   IBAN: ${kopf.iban}`, '   Bu-Tag     Wert       Vorgang'];
  for (const x of s.inhalt) {
    if (x.art === 'titel') zeilen.push(`   Anlage ${x.text}`);
    else if (!('cent' in x)) zeilen.push(`${' '.repeat(20)}${x.text.replace(/(EREF|MREF|CRED|IBAN|BIC|ABWA|TAN\d?) ?:/g, ' $1:').replace(/IBAN ?(?=[A-Z]{2}\d)/g, ' IBAN: ')}`);
    else if (x.art === 'start') zeilen.push(x.text ? `${' '.repeat(20)}alter Kontostand vom ${x.text}   ${euro(x.cent)}` : `${' '.repeat(20)}Übertrag von Blatt ${n - 1}   ${euro(x.cent)}`);
    else if (x.art === 'ende') zeilen.push(x.text ? `${' '.repeat(20)}neuer Kontostand vom ${x.text}   ${euro(x.cent)}` : `${' '.repeat(20)}Übertrag auf Blatt ${n + 1}   ${euro(x.cent)}`);
    else if (x.art === 'summe') zeilen.push(`${' '.repeat(20)}Summe Abschlussposten in EUR   ${euro(x.cent)}`);
    else if (x.art === 'anlage') zeilen.push(`${' '.repeat(20)}${x.text}${x.tage[0] ? `     ${x.tage[0]}` : ''}     bis ${x.tage[1]}.   ${x.cent === 0 ? '0,00 H' : euro(x.cent)}`);
    else zeilen.push(`   ${x.tage[0]}.${x.tage[1]}. ${x.tage[2]}.${x.tage[3]}. ${x.text}     ${euro(x.cent)}`);
  }
  return zeilen.join('\n');
}

const gut = (s: Seite) => Number(s.geht) * 8 + Number(s.tageFolgen) * 4 + Number(s.vollstaendig) * 2 + Number(!!s.nummer);

/** Alle Auszüge dieser Art in einer Datei. Eine Seite darf mehrfach gelesen vorliegen, es zählt die beste Lesung */
export function bankFotoLesen(lesungen: Lesung[]): { auszuege: Auszug[]; nochmal: number[] } {
  const seiten: Seite[] = [];
  for (const nr of [...new Set(lesungen.map((l) => l.seite))].sort((a, b) => a - b)) {
    const alle = lesungen.filter((l) => l.seite === nr).map(seiteLesen), beste = [...alle].sort((a, b) => gut(b) - gut(a))[0];
    // der Kopf darf aus einer anderen Lesung stammen
    for (const k of ['nummer', 'konto', 'blatt', 'iban'] as const) (beste as unknown as Record<string, unknown>)[k] ??= alle.find((x) => x[k] !== null)?.[k] ?? null;
    seiten.push(beste);
  }
  const gruppen: Seite[][] = [];
  for (const s of seiten) {
    const passt = (g: Seite[]) => (!s.nummer || g.some((x) => x.nummer === s.nummer)) && (!s.konto || g.every((x) => !x.konto || x.konto === s.konto));
    // ohne lesbare Nummer gehört die Seite zum Auszug davor
    const g = s.nummer ? gruppen.find(passt) : gruppen.at(-1) && passt(gruppen.at(-1)!) ? gruppen.at(-1) : undefined;
    if (g) g.push(s); else gruppen.push([s]);
  }
  const nochmal = new Set<number>(), auszuege: Auszug[] = [];
  for (const g of gruppen) {
    // doppelt fotografierte Seiten zählen einmal; die Reihenfolge gibt die aufgedruckte Seitenzahl vor
    const je = new Map<number, Seite>();
    const gezaehlt = g.every((s) => s.blatt);
    for (const [i, s] of g.entries()) { const k = gezaehlt ? s.blatt! : i + 1, da = je.get(k); if (!da || gut(s) > gut(da)) je.set(k, s); }
    const folge = [...je].sort((a, b) => a[0] - b[0]);
    const nummer = g.find((s) => s.nummer)?.nummer, iban = g.find((s) => s.iban)?.iban;
    for (const [, s] of folge) if (!s.geht || !s.tageFolgen) nochmal.add(s.seite);
    if (!nummer || !iban) { g.forEach((s) => nochmal.add(s.seite)); continue; }
    const a = auszugLesen(folge.map(([, s], i) => alsText(s, { nummer, iban }, i + 1)).join('\f'));
    // eine unlesbare Anlage hält den Auszug nicht auf – dann fehlen nur die Einzelposten zum Abschluss
    const schlecht = folge.filter(([, s]) => !s.geht && !s.nurAnlage).map(([n]) => n);
    const stand = (s: Seite, art: 'start' | 'ende') => s.inhalt.find((x): x is Posten => x.art === art)?.cent;
    const mitStand = folge.filter(([, s]) => stand(s, 'start') !== undefined && stand(s, 'ende') !== undefined);
    const bruch = mitStand.find(([, s], i) => i > 0 && stand(s, 'start') !== stand(mitStand[i - 1][1], 'ende'));
    const fehler = schlecht.length ? `Seite ${schlecht.join(', ')} ist nicht vollständig lesbar. Bitte gerade und vollständig neu fotografieren.`
      : bruch ? `Seite ${bruch[0]} schließt nicht an die Seite davor an. Bitte prüfen, ob alle Seiten dabei sind.` : null;
    if (!a) {
      // erste oder letzte Seite fehlt: ohne alten und neuen Kontostand gibt es keinen Zeitraum
      const [n, j] = nummer.split('/').map(Number);
      auszuege.push({ nummer: n, jahr: j, iban, von: '', bis: '', anfangssaldo: 0, endsaldo: 0, zeilen: [], fehler: fehler ?? 'Alter oder neuer Kontostand fehlt. Bitte alle Seiten des Auszugs in einer Datei ablegen.' });
      continue;
    }
    for (const z of a.zeilen) { const [n, s] = folge[z.blatt - 1]; z.seite = s.seite; z.blatt = n; }
    auszuege.push({ ...a, fehler: fehler ?? a.fehler });
  }
  return { auszuege, nochmal: [...nochmal].sort((a, b) => a - b) };
}
