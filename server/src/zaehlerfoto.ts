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
  /** Neigung der Schriftzeile (0 = waagerecht, positiv = fällt nach rechts ab) */
  neigung?: number;
}

/** was die Auswertung von einem bekannten Zähler braucht */
export interface FotoZaehler {
  id: number; geraetNr?: string | null; letzte: { stand: number } | null;
  /** Bezeichnung – daran erkennt die Auswertung Zähler für die Einspeisung (gleiches Gerät, gleiche Nummer wie der Bezug) */
  titel?: string;
}
/** Zähler für die Einspeisung (Kennzahl 2.8.0), erkennbar an der Bezeichnung */
export const istEinspeisung = (titel: string | null | undefined) => /einspeis/i.test(titel ?? '');

export interface FotoWerte {
  /** Zählernummer vom Typenschild (Schreibweise des Portals, wenn der Zähler bekannt ist) */
  nummer: string | null;
  /** eindeutig passender Zähler aus der Liste */
  zaehlerId: number | null;
  stand: number | null;
  /** false: Stand passt nicht zum vorigen oder wurde nur schlecht gelesen – besonders genau prüfen */
  standSicher: boolean;
  /** digitale Anzeige zeigt gerade die Einspeisung (Kennzahl 2.8.x), nicht den Bezug */
  einspeisung: boolean;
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

const ohneLuecken = (z: BildZeile) => z.text.replace(/\s/g, '');
const anzahlZiffern = (z: BildZeile) => (z.ziffern.match(/\d/g) ?? []).length;
const links = (z: BildZeile) => z.x - z.b / 2;
const rechts = (z: BildZeile) => z.x + z.b / 2;
/** Einheit hinter der Anzeige, auch halb gelesen („wh“, „lkWh“) */
const EINHEIT = /[iIlLT1|]?(k?w{1,2}h?|kw[a-z]{0,2}|mwh|m[³3²2]?)$/i;
const NUR_EINHEIT = /^[iIlLT1|]?kwh$/i;

/** beginnt `z` rechts von `a` auf gleicher Höhe? */
const danebenRechts = (a: BildZeile, z: BildZeile) => Math.abs(z.y - a.y) < Math.max(a.h, z.h) * 0.6 && links(z) > a.x && links(z) - rechts(a) < a.h * 9;

/**
 * Kennzahl (OBIS) einer digitalen Anzeige: 1.8.0 = Bezug, 2.8.0 = Einspeisung. Die Punkte gehen beim Lesen oft verloren,
 * deshalb zählt sie nur, wenn rechts daneben der Stand oder die Einheit steht.
 */
function kennzahl(zeilen: BildZeile[]): BildZeile | null {
  return zeilen.find((z) => /^[12]?[.,]?8[.,]?[012]$/.test(ohneLuecken(z)) && /^[12.]/.test(ohneLuecken(z))
    && zeilen.some((q) => q !== z && danebenRechts(z, q) && (NUR_EINHEIT.test(ohneLuecken(q)) || (q.h >= z.h * 0.8 && anzahlZiffern(q) >= 4)))) ?? null;
}

/** Kennzahl und Stand als eine Stelle gelesen („2.8.0000123kWh“, „280000123kWh“): in zwei Stellen teilen */
function getrennt(zeilen: BildZeile[]): BildZeile[] {
  return zeilen.flatMap((z) => {
    const m = /^[12]([.,]?)8([.,]?)0[.,]?/.exec(z.ziffern), t = /^[12][.,]?8[.,]?[0oO][.,]?/.exec(ohneLuecken(z));
    const rest = anzahlZiffern(z) - 3;
    if (!m || !t || rest < 5 || !(m[1] || m[2] || (rest >= 6 && /^[iIlLT|]?k?w{1,2}h?$/i.test(ohneLuecken(z).replace(/^.*\d/, ''))))) return [z];
    const anteil = 3 / ohneLuecken(z).length * z.b;
    return [
      { ...z, text: t[0], ziffern: m[0], rot: z.rot.slice(0, 3), x: links(z) + anteil / 2, b: anteil },
      { ...z, text: ohneLuecken(z).slice(t[0].length), ziffern: z.ziffern.slice(m[0].length), rot: z.rot.slice(3), x: rechts(z) - (z.b - anteil) / 2, b: z.b - anteil },
    ];
  });
}

/** Feld zwischen Kennzahl und Einheit, wenn dort kein Stand gefunden wurde (Schatten auf der Anzeige) – zum gezielten Nachlesen */
export function anzeigeFeld(zeilen: BildZeile[]): { x: number; y: number; b: number; h: number } | null {
  const kz = kennzahl(zeilen);
  if (!kz) return null;
  const einheit = zeilen.find((z) => NUR_EINHEIT.test(ohneLuecken(z)) && danebenRechts(kz, z));
  if (!einheit || links(einheit) - rechts(kz) < kz.h * 2) return null;
  const x0 = rechts(kz) + kz.h * 0.1, x1 = links(einheit) + kz.h * 0.4;
  return { x: (x0 + x1) / 2, y: kz.y, b: x1 - x0, h: kz.h };
}

/**
 * Dieselbe Stelle kann mehrfach gelesen sein: Bruchstücke („345“) weichen der längeren Lesung („012345“), und Lesungen,
 * die Kennzahl und Stand zusammenziehen („18.00010“), fallen weg.
 */
function ohneDoppelte(zeilen: BildZeile[], kz: BildZeile | null): BildZeile[] {
  const ueber = (a: BildZeile, b: BildZeile) => Math.abs(a.y - b.y) < Math.max(a.h, b.h) * 0.6 && Math.min(rechts(a), rechts(b)) - Math.max(links(a), links(b)) > Math.min(a.b, b.b) * 0.5;
  const nur = (z: BildZeile) => z.ziffern.replace(/\D/g, '');
  const rest = zeilen.filter((z) => !(kz && z !== kz && ueber(z, kz)));
  /** q ersetzt z: dieselben Ziffern besser gelesen, oder mehr davon */
  const besser = (q: BildZeile, z: BildZeile) => (nur(q) === nur(z) ? q.schwach > z.schwach : q.schwach >= 0.6 && nur(q).includes(nur(z)));
  return rest.filter((z) => z === kz || !nur(z) || !rest.some((q) => q !== z && ueber(z, q) && besser(q, z)));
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
      const l = links(a), r = rechts(n);
      o.teile.push(n);
      o.z = { text: a.text + n.text, ziffern: a.ziffern + n.ziffern, rot: [...a.rot, ...n.rot], sicher: Math.min(a.sicher, n.sicher), schwach: Math.min(a.schwach, n.schwach),
        x: (l + r) / 2, y: a.y, b: r - l, h: a.h };
    }
  }
  return out;
}

/** passt der Stand zum vorigen? Nach unten nie, nach oben großzügig – die genaue Prüfung macht `pruefen` in zaehlerstand.ts */
const passt = (v: number, vorher: number) => v >= vorher && v <= Math.max(vorher * 3, vorher + 20_000);

interface Kandidat { wert: number; h: number; sicher: boolean; lesbar: boolean; gut: boolean; teile: BildZeile[] }

function kandidat(z: BildZeile, teile: BildZeile[], vorher: number | null): Kandidat | null {
  const t = ohneLuecken(z).replace(EINHEIT, '');
  // technische Angaben (3x230/400V, x0,01, Q3 4 R80) und Nummern fallen weg; erlaubt sind Ziffern und Buchstaben, für die sie oft gehalten werden
  if (!/^[\dOoDUuISBZEhbgqlA.,|]+$/.test(t) || (t.match(/\d/g) ?? []).length < t.replace(/[.,|]/g, '').length / 2) return null;
  // Komma ist nur, was allein und höchstens drei Stellen vor dem Ende steht; am Rand ist es Schmutz
  const roh = z.ziffern.replace(/^[.,]+|[.,]+$/g, '');
  const ziffern = roh.replace(/[.,]/g, '');
  const n = ziffern.length;
  if (n < 3 || n > 9 || (n === 3 && vorher === null) || /^0+$/.test(ziffern) && n < 4) return null;
  const teileKomma = roh.split(/[.,]/);
  if (teileKomma.length > 2) return null;   // Datum oder Kennzahl
  let nk: number | null = teileKomma.length === 2 && teileKomma[1].length <= 3 && teileKomma[0] ? teileKomma[1].length : null;
  if (nk === null && z.rot.length === n) {
    let r = 0;
    while (r < n && z.rot[n - 1 - r]) r++;
    if (r > 0 && r <= 3 && r < n) nk = r;
  }
  // eine einzelne wacklige Ziffer reicht, um zum genauen Hinsehen aufzufordern (falsch gelesene liegen meist unter 0,7)
  // ohne passenden vorigen Stand gibt es keine Gegenprobe; eine Jahreszahl vom Typenschild wäre sonst ein glatter Stand
  if ((vorher ?? 0) < 1000 && /^(19|20)\d\d$/.test(roh)) return null;
  const lesbar = z.sicher >= 0.85 && z.schwach >= 0.75, sicher = lesbar;
  const wert = (k: number) => Number(k ? `${ziffern.slice(0, n - k)}.${ziffern.slice(n - k)}` : ziffern);
  if (vorher === null) return { wert: wert(nk ?? 0), h: z.h, sicher, lesbar, gut: true, teile };
  if (passt(wert(nk ?? 0), vorher)) return { wert: wert(nk ?? 0), h: z.h, sicher, lesbar, gut: true, teile };
  // Komma nicht erkannt: die Stellung nehmen, die zum vorigen Stand passt (kleinster Zuwachs) – nicht bei
  // wackligen Ziffern oder fast neuem Zähler, da passt irgendeine Stellung fast immer
  const andere = nk === null && z.schwach >= 0.6 && vorher >= 100 ? [1, 2, 3].filter((k) => k < n).map(wert).filter((v) => passt(v, vorher)).sort((a, b) => a - b) : [];
  if (andere.length) return { wert: andere[0], h: z.h, sicher, lesbar, gut: true, teile };
  return { wert: wert(nk ?? 0), h: z.h, sicher: false, lesbar, gut: false, teile };
}

/**
 * Werte aus den Textstellen: Zähler über seine Nummer suchen, dann den Stand – die größte Ziffernfolge, die zum vorigen
 * Stand passt. `gewaehlt` = im Formular schon gewählter Zähler (zählt, wenn das Foto keinen anderen eindeutig zeigt).
 */
export function fotoAuswerten(gelesen: BildZeile[], zaehler: FotoZaehler[], gewaehlt?: number | null): FotoWerte {
  const zeilen = getrennt(gelesen);
  const kz = kennzahl(zeilen);
  const einspeisung = !!kz && /^2/.test(ohneLuecken(kz));
  const alle = bekannte(zeilen, zaehler);
  // Bezug und Einspeisung in einem Gerät: Die Kennzahl der Anzeige sagt, welcher der beiden Zähler gemeint ist
  const nachKennzahl = kz && alle.length > 1 ? alle.filter((q) => istEinspeisung(q.titel) === einspeisung) : [];
  const treffer = nachKennzahl.length ? nachKennzahl : alle;
  // zwei Zähler mit gleicher Nummer: nur der gewählte ist eindeutig
  const passend = treffer.length === 1 ? treffer[0] : treffer.find((z) => z.id === gewaehlt) ?? null;
  const z = passend ?? zaehler.find((q) => q.id === gewaehlt) ?? null;
  const vorher = z?.letzte?.stand ?? null;
  const nummern = new Set(treffer.map((q) => falten(q.geraetNr ?? '')));
  // steht eine Kennzahl da, ist nur der Wert rechts daneben der Stand – nicht Aufkleber oder Typenschild
  const ks = verbunden(ohneDoppelte(zeilen, kz).filter((q) => !kz || (q !== kz && danebenRechts(kz, q))))
    .filter((q) => ![...nummern].some((n) => falten(q.z.text).includes(n) || fastGleich(falten(q.z.text), n)))
    .map((q) => kandidat(q.z, q.teile, vorher)).filter((q) => q !== null)
    .sort((a, b) => Number(b.gut) - Number(a.gut) || b.h - a.h);
  // passt nicht zum vorigen Stand und ist schlecht gelesen: lieber kein Vorschlag als ein falscher
  const k = ks[0]?.gut || ks[0]?.lesbar ? ks[0] : null;
  return {
    nummer: treffer[0]?.geraetNr ?? freieNummer(zeilen, new Set(k?.teile)),
    zaehlerId: passend?.id ?? null,
    stand: k?.wert ?? null,
    // ein großer Sprung kann stimmen, soll aber angesehen werden – bei fast neuen Zählern „passt“ sonst jede Zahl vom Typenschild
    standSicher: !!k?.sicher && (vorher === null || k.wert <= vorher * 2 + 1000),
    einspeisung,
  };
}
