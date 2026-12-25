/**
 * Zählernummer und Zählerstand aus dem Foto eines Zählers – Auswertung der gelesenen Textstellen (reine Logik, ohne
 * Importe; Server und Oberfläche nutzen dieselbe Datei). Das Lesen selbst: server/src/lib/bildtext.ts.
 * Das Ergebnis ist immer nur ein Vorschlag: Die Oberfläche zeigt ihn an, gespeichert wird erst nach dem Prüfen.
 * Getestet in server/test/zaehlerfoto.test.ts.
 */

/** eine Textstelle auf dem Foto; Lage und Größe in Bruchteilen der Bildhöhe */
export interface BildZeile {
  text: string;
  /** Sicherheit der Lesung, Mittel über die Zeichen (0 bis 1) */
  sicher: number;
  /** Sicherheit der unsichersten Ziffer aus `ziffern` */
  schwach: number;
  /** dieselbe Stelle nur als Ziffern (und Komma/Punkt) gelesen – für Siebensegment-Anzeigen */
  ziffern: string;
  /** je Ziffer aus `ziffern`: rot unterlegt (Nachkommastelle)? */
  rot: boolean[];
  /** Mitte, Breite, Höhe */
  x: number; y: number; b: number; h: number;
}

/** was die Auswertung von einem bekannten Zähler braucht */
export interface FotoZaehler { id: number; geraetNr?: string | null; letzte: { stand: number } | null }

export interface FotoWerte {
  /** Zählernummer vom Typenschild (Schreibweise des Portals, wenn der Zähler bekannt ist) */
  nummer: string | null;
  /** eindeutig passender Zähler aus der Liste */
  zaehlerId: number | null;
  stand: number | null;
  /** false: Stand passt nicht zum vorigen oder wurde nur schlecht gelesen – besonders genau prüfen */
  standSicher: boolean;
}

/** nur Buchstaben und Ziffern, leicht verwechselte Zeichen gleichgesetzt */
const falten = (t: string) => t.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/[OQD]/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2');

/** höchstens ein Zeichen falsch, zu viel oder zu wenig? */
function fastGleich(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const [ra, rb] = [a.slice(i), b.slice(i)];
  return ra.slice(1) === rb.slice(1) || ra.slice(1) === rb || ra === rb.slice(1);
}

/** Zähler, deren Nummer auf dem Foto steht – erst genau, nur sonst mit einem Lesefehler (ab 8 Stellen) */
function bekannte(zeilen: BildZeile[], zaehler: FotoZaehler[]): FotoZaehler[] {
  const mit = zaehler.map((z) => ({ z, n: falten(z.geraetNr ?? '') })).filter((q) => q.n.length >= 5);
  const texte = zeilen.map((q) => falten(q.text));
  const genau = mit.filter((q) => texte.some((t) => t.includes(q.n)));
  // steht eine Nummer in der anderen („123456“ in „9123456“), zählt die längere
  const laengste = genau.filter((q) => !genau.some((r) => r.n.length > q.n.length && r.n.includes(q.n)));
  if (laengste.length) return laengste.map((q) => q.z);
  return mit.filter((q) => q.n.length >= 8 && texte.some((t) => fastGleich(t, q.n) || fastGleich(t.replace(/^N[R0]?/, ''), q.n))).map((q) => q.z);
}

const HERSTELLER = /[1I|l]([A-Z]{3}\d{10})(?!\d)/;
const MIT_NR = /N[ro°º]?\.?:?(\d{5,14})(?!\d)/;

/** Nummer eines unbekannten Zählers: Herstellerkennung (1 EMH00 1234 5678), „Nr. …“ oder eine lange reine Ziffernfolge */
function freieNummer(zeilen: BildZeile[], ausser: Set<BildZeile>): string | null {
  const texte = zeilen.filter((z) => !ausser.has(z)).map((z) => ({ t: z.text.replace(/\s/g, ''), h: z.h }));
  for (const { t } of texte) { const m = HERSTELLER.exec(t); if (m) return `1${m[1]}`; }
  for (const { t } of texte) { const m = MIT_NR.exec(t); if (m) return m[1]; }
  const lang = texte.filter((q) => /^\d{7,14}$/.test(q.t)).sort((a, b) => b.h - a.h);
  return lang[0]?.t ?? null;
}

/** nebeneinanderliegende Ziffernfelder zusammenfügen (das rote Feld wird oft als eigene Stelle gefunden) */
function verbunden(zeilen: BildZeile[]): { z: BildZeile; teile: BildZeile[] }[] {
  const ziffernfeld = (z: BildZeile) => /^[\dOo.,\s]+$/.test(z.text);
  const out = zeilen.map((z) => ({ z, teile: [z] }));
  for (const o of out) {
    if (!ziffernfeld(o.z)) continue;
    for (;;) {
      const a = o.z;
      const n = zeilen.find((q) => !o.teile.includes(q) && ziffernfeld(q) && q.h > a.h * 0.6 && q.h < a.h * 1.5 && Math.abs(q.y - a.y) < a.h * 0.6
        && q.x > a.x && q.x - q.b / 2 - (a.x + a.b / 2) < a.h * 0.6 && q.x - q.b / 2 - (a.x + a.b / 2) > -a.h * 0.7);
      if (!n) break;
      const links = a.x - a.b / 2, rechts = n.x + n.b / 2;
      o.teile.push(n);
      o.z = { text: a.text + n.text, ziffern: a.ziffern + n.ziffern, rot: [...a.rot, ...n.rot], sicher: Math.min(a.sicher, n.sicher), schwach: Math.min(a.schwach, n.schwach),
        x: (links + rechts) / 2, y: a.y, b: rechts - links, h: a.h };
    }
  }
  return out;
}

/** passt der Stand zum vorigen? Nach unten nie, nach oben großzügig – die genaue Prüfung macht `pruefen` in zaehlerstand.ts */
const passt = (v: number, vorher: number) => v >= vorher && v <= Math.max(vorher * 3, vorher + 20_000);

interface Kandidat { wert: number; h: number; sicher: boolean; gut: boolean; teile: BildZeile[] }

function kandidat(z: BildZeile, teile: BildZeile[], vorher: number | null): Kandidat | null {
  const t = z.text.replace(/\s/g, '').replace(/(kwh|mwh|m[³3²2]?)$/i, '');
  // technische Angaben (3x230/400V, x0,01, Q3 4 R80) und Nummern fallen weg; erlaubt sind Ziffern und Buchstaben, für die sie oft gehalten werden
  if (!/^[\dOoDISBZEhbgqlA.,|]+$/.test(t) || (t.match(/\d/g) ?? []).length < t.replace(/[.,|]/g, '').length / 2) return null;
  // Komma ist nur, was allein und höchstens drei Stellen vor dem Ende steht; am Rand ist es Schmutz
  const roh = z.ziffern.replace(/^[.,]+|[.,]+$/g, '');
  const ziffern = roh.replace(/[.,]/g, '');
  const n = ziffern.length;
  if (n < 3 || n > 9 || (n === 3 && vorher === null) || /^0+$/.test(ziffern) && n < 4) return null;
  const teileKomma = roh.split(/[.,]/);
  let nk: number | null = teileKomma.length === 2 && teileKomma[1].length <= 3 && teileKomma[0] ? teileKomma[1].length : null;
  if (nk === null && z.rot.length === n) {
    let r = 0;
    while (r < n && z.rot[n - 1 - r]) r++;
    if (r > 0 && r <= 3 && r < n) nk = r;
  }
  // eine einzelne wacklige Ziffer reicht, um zum genauen Hinsehen aufzufordern (falsch gelesene liegen meist unter 0,7)
  const sicher = z.sicher >= 0.85 && z.schwach >= 0.75;
  const wert = (k: number) => Number(k ? `${ziffern.slice(0, n - k)}.${ziffern.slice(n - k)}` : ziffern);
  if (vorher === null) return { wert: wert(nk ?? 0), h: z.h, sicher, gut: true, teile };
  if (passt(wert(nk ?? 0), vorher)) return { wert: wert(nk ?? 0), h: z.h, sicher, gut: true, teile };
  // Komma nicht erkannt: die Stellung nehmen, die zum vorigen Stand passt (kleinster Zuwachs)
  const andere = nk === null ? [1, 2, 3].filter((k) => k < n).map(wert).filter((v) => passt(v, vorher)).sort((a, b) => a - b) : [];
  if (andere.length) return { wert: andere[0], h: z.h, sicher, gut: true, teile };
  return { wert: wert(nk ?? 0), h: z.h, sicher: false, gut: false, teile };
}

/**
 * Werte aus den Textstellen: Zähler über seine Nummer suchen, dann den Stand – die größte Ziffernfolge, die zum vorigen
 * Stand passt. `gewaehlt` = im Formular schon gewählter Zähler (zählt, wenn das Foto keinen anderen eindeutig zeigt).
 */
export function fotoAuswerten(zeilen: BildZeile[], zaehler: FotoZaehler[], gewaehlt?: number | null): FotoWerte {
  const treffer = bekannte(zeilen, zaehler);
  // zwei Zähler mit gleicher Nummer (z. B. Bezug und Einspeisung in einem Gerät): nur der gewählte ist eindeutig
  const passend = treffer.length === 1 ? treffer[0] : treffer.find((z) => z.id === gewaehlt) ?? null;
  const z = passend ?? zaehler.find((q) => q.id === gewaehlt) ?? null;
  const vorher = z?.letzte?.stand ?? null;
  const nummern = new Set(treffer.map((q) => falten(q.geraetNr ?? '')));
  const ks = verbunden(zeilen)
    .filter((q) => ![...nummern].some((n) => falten(q.z.text).includes(n) || fastGleich(falten(q.z.text), n)))
    .map((q) => kandidat(q.z, q.teile, vorher)).filter((q) => q !== null)
    .sort((a, b) => Number(b.gut) - Number(a.gut) || b.h - a.h);
  const k = ks[0] ?? null;
  return {
    nummer: treffer[0]?.geraetNr ?? freieNummer(zeilen, new Set(k?.teile)),
    zaehlerId: passend?.id ?? null,
    stand: k?.wert ?? null,
    standSicher: !!k?.sicher,
  };
}
