/**
 * Fotografierte oder gescannte Kontoauszüge lesen (docs/tco/kontoauszuege.md): Seiten als Bild, Texterkennung im Container,
 * Auswertung in auszug-foto.ts. Das dauert je Seite einige Sekunden bis eine halbe Minute. Deshalb läuft es im Hintergrund,
 * eine Datei nach der anderen; die Oberfläche fragt den Stand ab. Das Ergebnis bleibt eine Stunde im Speicher, damit beim
 * Ablegen nicht noch einmal gelesen wird und genau das gespeichert wird, was angezeigt wurde.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import { dokumentZeilen } from '../../../../server/src/lib/bildtext.js';
import { bildText, pdfErsteSeiteAlsBild, pdfSeitenzahl } from '../../../../server/src/lib/texterkennung.js';
import type { Auszug } from './auszug-lesen.js';
import { fotoAuszuegeLesen, type Lesung } from './auszug-foto.js';

const SEITEN_MAX = 20;
const KANTE = 3600;
/** Kantenlänge für die Suche nach Text; ist etwas unlesbar, wird die Seite in der nächsten Größe noch einmal gelesen */
const DURCHGAENGE = [2000, 2400, 1600];
const HALTBAR = 60 * 60_000;

/** Fotografierter Sparkassen-Auszug? Kurzer Blick auf die ersten zwei Seiten, damit andere Scans nicht lange warten */
export async function istFotoAuszug(pdf: Buffer): Promise<boolean> {
  const seiten = Math.min(2, await pdfSeitenzahl(pdf));
  for (let s = 1; s <= seiten; s++) {
    let t = '';
    try { t = await bildText(await pdfErsteSeiteAlsBild(pdf, 200, s, 1800)); } catch (e) { if (!(e instanceof BusinessError)) throw e; }
    if (/stand in E.R.*Ausz.?g ?Nr/i.test(t) || (/ontoausz/i.test(t) && /sparkasse/i.test(t))) return true;
  }
  return false;
}

interface Lauf { seite: number; seiten: number; fertig: boolean; auszuege: Auszug[]; fehler: string | null; zeit: number }
const laeufe = new Map<string, Lauf>();
let reihe: Promise<unknown> = Promise.resolve();

async function lesen(pdf: Buffer, l: Lauf): Promise<Auszug[]> {
  const seiten = await pdfSeitenzahl(pdf);
  if (seiten > SEITEN_MAX) throw new BusinessError(`Die Datei hat ${seiten} Seiten. Fotografierte Auszüge bitte mit höchstens ${SEITEN_MAX} Seiten je Datei ablegen.`);
  const lesungen: Lesung[] = [];
  let r: ReturnType<typeof fotoAuszuegeLesen> = { auszuege: [], nochmal: [] };
  let offen = Array.from({ length: seiten }, (_, i) => i + 1);
  for (const suche of DURCHGAENGE) {
    l.seiten = l.seite + offen.length;
    for (const seite of offen) {
      l.seite++;
      lesungen.push({ seite, zeilen: await dokumentZeilen(await pdfErsteSeiteAlsBild(pdf, 200, seite, KANTE), suche) });
    }
    r = fotoAuszuegeLesen(lesungen);
    offen = r.nochmal;
    if (!offen.length) break;
  }
  return r.auszuege;
}

/** Lesen anstoßen (oder den laufenden bzw. fertigen Lauf zu dieser Datei holen) */
export function fotoLauf(schluessel: string, pdf: Buffer): Lauf {
  for (const [k, l] of laeufe) if (l.fertig && Date.now() - l.zeit > HALTBAR) laeufe.delete(k);
  const da = laeufe.get(schluessel);
  if (da && !da.fehler) return da;
  const l: Lauf = { seite: 0, seiten: 0, fertig: false, auszuege: [], fehler: null, zeit: Date.now() };
  laeufe.set(schluessel, l);
  reihe = reihe.then(() => lesen(pdf, l)).then((a) => { l.auszuege = a; }, (e: Error) => {
    if (!(e instanceof BusinessError)) console.error(`Kontoauszug lesen: ${e.message}`);
    l.fehler = e instanceof BusinessError ? e.message : 'Der Auszug konnte nicht gelesen werden.';
  }).then(() => { l.fertig = true; l.zeit = Date.now(); });
  return l;
}
export const fotoErgebnis = (schluessel: string): Auszug[] | null => { const l = laeufe.get(schluessel); return l?.fertig && !l.fehler ? l.auszuege : null; };
/** Stand für die Oberfläche; unbekannte Läufe (Neustart) gelten als fertig, dann wird neu angestoßen */
export function fotoStand(schluessel: string[]): { fertig: boolean; text: string } {
  const offen = schluessel.map((s) => laeufe.get(s)).filter((l): l is Lauf => !!l && !l.fertig);
  const l = offen.find((x) => x.seite > 0);
  return { fertig: !offen.length, text: l ? `Foto wird gelesen, Seite ${l.seite} von ${l.seiten} …` : 'Foto wird gelesen …' };
}
