/**
 * Fotografierte Kontoauszüge der Sparkasse (schmale Zettel aus dem Auszugsdrucker, mehrere je Foto; docs/tco/kontoauszuege.md).
 * Eingabe sind die Textstellen der lokalen Texterkennung (server/src/lib/bildtext.ts) mit ihrer Lage im Foto.
 *
 * Eine Datei kann mehrere Auszüge enthalten, ein Zettel doppelt oder angeschnitten sein und auf einem anderen Blatt liegen.
 * Geraten wird nicht: Alter Kontostand + Zeilen müssen den neuen Kontostand ergeben, und aufeinanderfolgende Auszüge müssen
 * aneinander anschließen. Ein Haken vom Kassenprüfer auf der ersten Ziffer eines Kontostands stört dadurch nicht: Der
 * Kontostand ergibt sich aus der Rechnung, die lesbaren Ziffern müssen dazu passen.
 */
import type { BildZeile } from '../../../../server/src/zaehlerfoto.js';
import { kuerzen, mitJahr, type Auszug, type AuszugZeile, type Posten } from './auszug-lesen.js';

/** Textstelle, Neigung des Zettels herausgerechnet */
interface Wort { t: string; x: number; y: number; h: number; b: number }
interface Stand { datum: string; ziffern: string; plus: boolean }
interface Eintrag { datum: string; wert: string; betrag: number; /** Vorzeichen nicht gelesen – entscheidet die Rechnung */ ohneZeichen: boolean; art: string; roh: string; anlage: number | null }
interface Zettel {
  seite: number; /** Lage auf der Seite: derselbe Zettel in mehreren Lesungen */ y: number; nummer: number | null; art: 'blatt' | 'anlage'; nr: number;
  iban: string | null; bank: string;
  start: (Stand & { vorNr: number | null }) | null; ende: Stand | null;
  eintraege: Eintrag[]; vollstaendig: boolean;
  /** Anlage: Tag der Abrechnung, Posten und Summe */
  abrechnung: string | null; posten: Posten[]; summe: number | null;
}

const iso = (d: string) => `${d.slice(6, 10)}-${d.slice(3, 5)}-${d.slice(0, 2)}`;
const tageBis = (von: string, bis: string) => (Date.parse(bis) - Date.parse(von)) / 86_400_000;
const DATUM = /(\d\d\.\d\d\.\d{4})/;
/** Betrag am Ende einer Textstelle; davor darf ein Haken als Zeichen gelesen sein („V1,00-“) */
const BETRAG = /(\d{1,3}(?:[.,]\d{3})*,\d{2})\s*([+-])$/;
const cent = (s: string) => Number(s.replace(/[.,]/g, ''));
function betrag(t: string): number | null {
  const m = BETRAG.exec(t);
  return m ? (m[2] === '-' ? -1 : 1) * cent(m[1]) : null;
}
const OHNE_ZEICHEN = /^\D?(\d{1,3}(?:[.,]\d{3})*,\d{2})$/;
/** Kontostand: lesbare Ziffern, auch wenn vorn oder hinten etwas fehlt */
const stand = (t: string, datum: string): Stand | null => (/[+-]$/.test(t) && /\d[.,]\d/.test(t) ? { datum, ziffern: t.replace(/[.,\s]/g, '').replace(/^\D+/, '').slice(0, -1), plus: t.endsWith('+') } : null);
/** passt ein gelesener Kontostand zum errechneten? Mindestens fünf Ziffern am Stück, höchstens ein Ende unlesbar */
function passt(s: Stand, wert: number): boolean {
  const w = String(Math.abs(wert)).padStart(3, '0');
  if (wert !== 0 && s.plus !== wert > 0) return false;
  if (s.ziffern === w) return true;
  const vorn = /^\d*/.exec(s.ziffern)![0], hinten = /\d*$/.exec(s.ziffern)![0];
  return (hinten === s.ziffern && hinten.length >= 5 && w.endsWith(hinten)) || (vorn !== s.ziffern && vorn.length >= 5 && w.startsWith(vorn));
}
const genau = (s: Stand | null): number | null => (s && /^\d{3,}$/.test(s.ziffern) ? (s.plus ? 1 : -1) * Number(s.ziffern) : null);

/** Prüfziffer nach ISO 13616 */
export function ibanGueltig(iban: string): boolean {
  if (!/^[A-Z]{2}\d{20}$/.test(iban)) return false;
  let r = 0;
  for (const c of `${iban.slice(4)}${iban.slice(0, 4)}`.replace(/[A-Z]/g, (b) => String(b.charCodeAt(0) - 55))) r = (r * 10 + Number(c)) % 97;
  return r === 1;
}
/** IBAN aus Bankleitzahl und Kontonummer – die stehen auf jedem Zettel */
export function ibanAus(blz: string, konto: string): string {
  const bban = blz + konto.padStart(10, '0');
  let r = 0;
  for (const c of `${bban}131400`) r = (r * 10 + Number(c)) % 97;
  return `DE${String(98 - r).padStart(2, '0')}${bban}`;
}

const KOPF = /UST.?ID|BLZ ?\d|girokonto/i;
const mittel = (l: number[]) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)] ?? 0;

/** Foto in Zettel teilen: Jeder beginnt mit der Kopfzeile der Bank */
function zettelTeilen(zeilen: BildZeile[]): { y: number; w: Wort[] }[] {
  const h = mittel(zeilen.filter((z) => z.b > 3 * z.h).map((z) => z.h));
  const koepfe: number[] = [];
  let letzte = -Infinity;
  for (const z of zeilen.filter((q) => KOPF.test(q.text)).sort((a, b) => a.y - b.y)) { if (z.y - letzte > 5 * h) koepfe.push(z.y - 1.5 * h); letzte = z.y; }
  return koepfe.map((von, i) => {
    const teil = zeilen.filter((z) => z.y >= von && z.y < (koepfe[i + 1] ?? Infinity));
    // jeder Zettel liegt anders schräg
    const s = mittel(teil.filter((z) => z.b > 6 * z.h).map((z) => z.neigung ?? 0));
    return { y: von, w: teil.map((z) => ({ t: z.text.replace(/。/g, '.').trim(), x: z.x, y: z.y - s * z.x, h: z.h, b: z.b })) };
  });
}
function reihen(w: Wort[], h: number): Wort[][] {
  const out: Wort[][] = [];
  for (const x of [...w].sort((a, b) => a.y - b.y)) {
    const r = out.at(-1);
    if (r && x.y - r.reduce((s, q) => s + q.y, 0) / r.length < 0.42 * h) r.push(x); else out.push([x]);
  }
  return out.map((r) => r.sort((a, b) => a.x - b.x));
}
const text = (r: Wort[]) => r.map((x) => x.t).join(' ');

function zettelLesen(alle: Wort[], seite: number, y: number): Zettel {
  const h = mittel(alle.filter((x) => x.b > 3 * x.h).map((x) => x.h));
  const links = Math.min(...alle.filter((x) => x.b > 4 * x.h).map((x) => x.x - x.b / 2));
  // Aufdrucke am linken Rand („Klimabeitrag“, Druckzeichen) gehören nicht zum Auszug
  const w = alle.filter((x) => x.x + x.b / 2 > links && (x.b > 1.5 * x.h || x.x > links + 2 * x.h));
  const rechts = Math.max(...w.map((x) => x.x + x.b / 2));
  const rand = links + 0.72 * (rechts - links);
  const oben = Math.min(...w.filter((x) => KOPF.test(x.t)).map((x) => x.y));
  /** Zahl rechts neben einem Wort im Kopf */
  const zahl = (m: RegExp): number | null => {
    const a = w.find((x) => m.test(x.t) && x.x > rand - 0.1 * (rechts - links) && x.y < oben + 6 * h);
    const n = a && (/(\d{1,3})$/.exec(a.t)?.[1] ?? w.filter((x) => x !== a && x.x > a.x && Math.abs(x.y - a.y) < 0.35 * h && /^\d{1,3}$/.test(x.t)).sort((p, q) => p.x - q.x)[0]?.t);
    return n ? Number(n) : null;
  };
  const anlage = w.some((x) => /^Anlage/.test(x.t) && x.x > rand && x.y < oben + 6 * h);
  const alles = reihen(w, h), ganz = alles.map(text).join('\n');
  const blz = /BLZ ?(\d{3} ?\d{3} ?\d{2})/.exec(ganz)?.[1].replace(/ /g, ''), konto = /konto ?(\d{4,10})\b/.exec(ganz)?.[1];
  const gelesen = /DE ?\d{2}(?: ?\d){18}/.exec(ganz)?.[0].replace(/ /g, '');
  const iban = gelesen && ibanGueltig(gelesen) ? gelesen : blz && konto ? ibanAus(blz, konto) : null;
  const z: Zettel = {
    seite, y, nummer: zahl(/^Kontoauszug/), art: anlage ? 'anlage' : 'blatt', nr: zahl(anlage ? /^Anlage/ : /^Blatt/) ?? 0, iban,
    bank: /((?:Kreis|Stadt)?sparkasse .+?) *(?:UST.?ID|\n|$)/i.exec(ganz)?.[1].trim() ?? '', start: null, ende: null, eintraege: [], vollstaendig: true, abrechnung: null, posten: [], summe: null,
  };
  if (anlage) {
    const am = /Abrechnung ?(\d\d\.\d\d\.\d{4})/.exec(ganz);
    z.abrechnung = am ? iso(am[1]) : null;
    for (const r of alles) {
      const t = text(r), b = betrag(r.at(-1)!.t), p = /^\W*([A-ZÄÖÜ].*?) (\d+) ?[xX×] ?\d/.exec(t);
      if (b === null) continue;
      if (p) z.posten.push({ text: p[1], anzahl: Number(p[2]), betrag: b }); else z.summe = b;
    }
    return z;
  }
  const vonBis = (m: RegExp, nicht?: RegExp) => alles.find((r) => m.test(text(r)) && !nicht?.test(text(r)));
  const START = /stand in E.R ?(?:am)? ?\D?.*Ausz.?g ?Nr/i, ENDE = /stand in E.R ?(?:am)? ?\D?.*\d{4}/i;
  const a = vonBis(START), e = vonBis(ENDE, /Ausz.?g ?Nr/i);
  const mitte = (r: Wort[]) => r[0].y;
  const [ya, ye] = [a ? mitte(a) : -Infinity, e ? mitte(e) : Infinity];
  const spalte = w.filter((x) => x.x > rand && /\d,\d|\d[+-]$/.test(x.t)).sort((p, q) => p.y - q.y);
  const amNaechsten = (y: number) => [...spalte].sort((p, q) => Math.abs(p.y - y) - Math.abs(q.y - y))[0];
  const sa = a && amNaechsten(ya), se = e && amNaechsten(ye);
  if (a) {
    const d = DATUM.exec(text(a)), s = d && sa && stand(sa.t, iso(d[1]));
    if (s) z.start = { ...s, vorNr: Number(/Nr\.? *(\d{1,3})(?![\d.,])/.exec(text(a))?.[1]) || null };
  }
  if (e) { const d = DATUM.exec(text(e)), s = d && se && stand(se.t, iso(d[1])); if (s) z.ende = s; }
  // Buchungszeilen: Tag links, „Wert:“ in der Mitte, Betrag rechts – jeweils von oben nach unten dieselbe Anzahl
  const innen = alles.filter((r) => mitte(r) > ya + 0.5 * h && mitte(r) < ye - 0.5 * h && r.some((x) => x.y > oben + 2 * h));
  const zeilen = innen.filter((r) => /^\d\d\.\d\d(?!\d|\.\d)/.test(r[0].t) && r[0].x - r[0].b / 2 < links + 0.12 * (rechts - links));
  const werte = w.filter((x) => x.x < rand && x.y > ya && x.y < ye).sort((p, q) => p.y - q.y).flatMap((x) => /ert:/.test(x.t) || w.some((v) => /ert:/.test(v.t) && !DATUM.test(v.t) && Math.abs(v.y - x.y) < 0.5 * h && v.x < x.x) ? DATUM.exec(x.t)?.[1] ?? [] : []);
  const betraege = spalte.filter((x) => x !== sa && x !== se && x.y > Math.max(ya, oben + 2 * h) && x.y < ye).map((x) => ({ b: betrag(x.t), o: OHNE_ZEICHEN.exec(x.t)?.[1] }));
  // mit altem Kontostand ist es immer Blatt 1
  if (z.start) z.nr = 1;
  z.vollstaendig = zeilen.length === werte.length && zeilen.length === betraege.length && betraege.every((x) => x.b !== null || x.o);
  if (!z.vollstaendig) return z;
  z.eintraege = zeilen.map((r, i): Eintrag => {
    const von = innen.indexOf(r), bis = zeilen[i + 1] ? innen.indexOf(zeilen[i + 1]) : innen.length;
    const ohne = (q: Wort[]) => text(q.filter((x) => x.x < rand && !/ert:/.test(x.t) && !/^\d\d\.\d\d\.\d{4}$/.test(x.t)));
    const block = innen.slice(von, bis);
    // nach einer Lücke folgt Anschrift oder Fußzeile, nicht mehr die Buchung
    const luecke = block.findIndex((q, n) => n > 0 && mitte(q) - mitte(block[n - 1]) > 1.6 * h);
    const wert = iso(werte[i]), unten = block.slice(1, luecke < 0 ? undefined : luecke).map(ohne).join(' ');
    const nr = /Anlage ?Nr\.? *(\d{1,2})?/i.exec(unten);
    return {
      wert, datum: mitJahr(`${r[0].t.slice(0, 5)}.`, wert), betrag: betraege[i].b ?? cent(betraege[i].o!), ohneZeichen: betraege[i].b === null, art: ohne(r).replace(/^.*?(?=[A-ZÄÖÜ][a-zäöü]{2})/, '').trim(),
      roh: unten.replace(/\S* ?Anlage ?Nr\.?( *\d{1,2})?/i, '').replace(/^siehe\s*$/, '').trim(), anlage: nr ? Number(nr[1]) || -1 : null,
    };
  });
  return z;
}

/** Entgelt der Bank: Der Auszug selbst ist der Beleg */
const entgelt = (e: Eintrag) => /^(Entgelt|Abschluss)/i.test(e.art) || (/^Rechnung/i.test(e.art) && /sparkasse/i.test(e.roh) && /entgelt/i.test(e.roh));

const gut = (z: Zettel) => Number(z.vollstaendig) * 1000 + z.eintraege.length * 10 - z.eintraege.filter((e) => e.ohneZeichen).length + z.posten.length + Number(!!z.start) + Number(!!z.ende) + Number(z.summe !== null);
/** häufigste Lesung einer Zahl, bei Gleichstand die erste */
function haeufigster(l: (number | null | undefined)[]): number | null {
  const da = l.filter((n): n is number => !!n), zahl = (n: number) => da.filter((x) => x === n).length;
  return [...da].sort((a, b) => zahl(b) - zahl(a))[0] ?? null;
}

export interface Lesung { seite: number; zeilen: BildZeile[]; /** dieselbe Seite mit tesseract gelesen, für Umlaute */ text?: string }

/**
 * Alle Auszüge einer Datei. Eine Seite darf mehrfach gelesen vorliegen (andere Bildgröße); je Zettel zählt die beste Lesung.
 * `nochmal`: Seiten, auf denen für einen Auszug noch etwas fehlt.
 */
export function fotoAuszuegeLesen(lesungen: Lesung[]): { auszuege: Auszug[]; nochmal: number[] } {
  const zettel = lesungen.flatMap((l) => zettelTeilen(l.zeilen).map(({ w, y }) => zettelLesen(w, l.seite, y))).reduce<Zettel[][]>((je, z) => {
    const da = je.find((g) => g[0].seite === z.seite && Math.abs(g[0].y - z.y) < 0.03);
    if (da) da.push(z); else je.push([z]);
    return je;
  }, []).map((g) => ({ ...[...g].sort((a, b) => gut(b) - gut(a))[0], nummer: haeufigster(g.map((z) => z.nummer)), nr: g.some((z) => z.start) ? 1 : haeufigster(g.map((z) => z.nr)) ?? 0 }))
    .sort((a, b) => a.seite - b.seite || a.y - b.y);
  // Die Nummer im Kopf ist oft verdeckt. Sie steht auch auf dem Folgeauszug („Kontostand am …, Auszug Nr. 1“) und ergibt sich aus
  // der Vornummer; im neuen Jahr beginnt die Zählung bei 1. Es gilt, was am häufigsten vorkommt.
  for (const z of zettel) {
    if (!z.start) continue;
    const bis = z.ende?.datum ?? z.eintraege.at(-1)?.wert ?? z.start.datum;
    z.nummer = haeufigster([zettel.find((x) => x.start?.vorNr && z.ende && x.start.datum === z.ende.datum)?.start?.vorNr, z.nummer,
      bis.slice(0, 4) !== z.start.datum.slice(0, 4) ? 1 : z.start.vorNr && z.start.vorNr + 1]);
  }
  // Folgeblatt mit unlesbarem Kopf: gehört zum Auszug davor
  for (const [i, z] of zettel.entries()) if (!z.nummer && !z.start && z.art === 'blatt') z.nummer = zettel.slice(0, i).reverse().find((x) => x.art === 'blatt' && x.nummer)?.nummer ?? null;
  const gruppen = new Map<string, Zettel[]>();
  for (const z of zettel) if (z.nummer && z.iban) { const k = `${z.iban}|${z.nummer}`; gruppen.set(k, [...(gruppen.get(k) ?? []), z]); }
  const roh = [...gruppen].flatMap(([k, alle]) => {
    // derselbe Zettel zweimal fotografiert: den besser lesbaren nehmen
    const je = new Map<string, Zettel>();
    for (const z of alle) { const s = `${z.art}|${z.nr}`, da = je.get(s); if (!da || gut(z) > gut(da)) je.set(s, z); }
    // Blätter nur mit Hinweisen der Bank zählen nicht mit
    const blaetter = [...je.values()].filter((z) => z.art === 'blatt' && (z.start || z.ende || z.eintraege.length || !z.vollstaendig)).sort((a, b) => a.nr - b.nr);
    const start = blaetter.find((z) => z.start)?.start ?? null, ende = blaetter.find((z) => z.ende)?.ende ?? null;
    if (!start || !ende) return [];
    return [{ seiten: [...new Set(alle.filter((z) => z.art === 'blatt').map((z) => z.seite))], iban: k.split('|')[0], nummer: Number(k.split('|')[1]), bank: alle.find((z) => z.bank)?.bank ?? '', blaetter, start, ende }];
  }).sort((a, b) => a.iban.localeCompare(b.iban) || a.ende.datum.localeCompare(b.ende.datum));
  // Zettel, die keinem vollständigen Auszug zugeordnet sind (Kopf oder Kontostand unlesbar)
  const lose = zettel.filter((z) => z.art === 'blatt' && (z.start || z.ende || z.eintraege.length) && !roh.some((r) => r.iban === z.iban && r.nummer === z.nummer)).map((z) => z.seite);

  // Anlagen sind durchgezählt – eine unlesbare Nummer folgt auf die vorige
  for (const r of roh) { let n = 0; for (const e of r.blaetter.flatMap((z) => z.eintraege)) if (e.anlage !== null) { n = e.anlage > 0 ? e.anlage : n + 1; e.anlage = n; } }

  const auszuege = roh.map((r, i): Auszug => {
    const vor = roh[i - 1]?.iban === r.iban && roh[i - 1].ende.datum === r.start.datum ? roh[i - 1] : null;
    const nach = roh[i + 1]?.iban === r.iban && roh[i + 1].start.datum === r.ende.datum ? roh[i + 1] : null;
    const anfang = [r.start, ...(vor ? [vor.ende] : [])], schluss = [r.ende, ...(nach ? [nach.start] : [])];
    // Kontostände: einer muss vollständig gelesen sein, alle Lesungen müssen zur Rechnung passen
    const alle = r.blaetter.flatMap((z) => z.eintraege), offen = alle.filter((e) => e.ohneZeichen);
    const pruefen = (summe: number): number | null => [...anfang.map(genau), ...schluss.map((s) => { const g = genau(s); return g === null ? null : g - summe; })]
      .find((v) => v !== null && anfang.every((s) => passt(s, v)) && schluss.every((s) => passt(s, v + summe))) ?? null;
    // fehlende Vorzeichen: Es muss genau eine Möglichkeit geben, mit der die Rechnung aufgeht
    const loesungen: { a: number; summe: number; minus: Set<Eintrag> }[] = [];
    if (offen.length <= 4) for (let m = 0; m < 2 ** offen.length; m++) {
      const minus = new Set(offen.filter((_, n) => m & (1 << n)));
      const summe = alle.reduce((s, e) => s + (minus.has(e) ? -e.betrag : e.betrag), 0), v = pruefen(summe);
      if (v !== null) loesungen.push({ a: v, summe, minus });
    }
    const l = loesungen.length === 1 ? loesungen[0] : null;
    for (const e of l?.minus ?? []) e.betrag = -e.betrag;
    const zeilen: AuszugZeile[] = r.blaetter.flatMap((z) => z.eintraege.map((e) => ({ z, e }))).map(({ z, e }, n) => {
      // die Anlage gehört zur Buchung, wenn Betrag und Tag passen: abgerechnet wird bis zu fünf Tage vor der Wertstellung
      const an = zettel.find((x) => x.art === 'anlage' && x.iban === r.iban && x.summe === e.betrag && x.abrechnung !== null && tageBis(x.abrechnung, e.wert) >= 0 && tageBis(x.abrechnung, e.wert) <= 5);
      const stimmt = e.anlage !== null && an && an.posten.reduce((s, p) => s + p.betrag, 0) === e.betrag;
      return {
        pos: n + 1, datum: e.datum, wert: e.wert, betrag: e.betrag / 100, art: e.art, text: kuerzen(e.roh), blatt: z.nr || 1, seite: z.seite, gebuehr: entgelt(e),
        anlage: e.anlage, posten: stimmt ? an.posten.map((p) => ({ ...p, betrag: p.betrag / 100 })) : null,
      };
    });
    const luecke = r.blaetter.some((z) => !z.vollstaendig);
    const fehler = luecke ? 'Nicht alle Zeilen sind lesbar. Bitte den Auszug gerade und vollständig neu fotografieren.'
      : !l ? 'Die Summe der gelesenen Zeilen ergibt nicht den neuen Kontostand.' : r.start.datum > r.ende.datum ? 'Der Zeitraum des Auszugs ist nicht lesbar.' : null;
    return {
      nummer: r.nummer, jahr: Number(r.ende.datum.slice(0, 4)), iban: r.iban, von: r.start.datum, bis: r.ende.datum, bank: r.bank, fehler, zeilen,
      anfangssaldo: (l?.a ?? genau(r.start) ?? 0) / 100, endsaldo: (l ? l.a + l.summe : genau(r.ende) ?? 0) / 100,
    };
  });
  return { auszuege, nochmal: [...new Set([...roh.flatMap((r, i) => (auszuege[i].fehler ? r.seiten : [])), ...lose])].sort((a, b) => a - b) };
}
