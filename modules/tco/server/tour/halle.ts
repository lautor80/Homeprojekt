import { readFile } from 'node:fs/promises';
import path from 'node:path';
import QRCode from 'qrcode';
import { APP_ROOT } from '../../../../server/src/config.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { Pdf } from '../../../../server/src/lib/pdfdoc.js';
import { qrLesen } from '../../../../server/src/lib/qr-lesen.js';
import { ECHT_WOCHE, montag } from '../../web/tennis/tour/regeln.js';
import { belegungLesen, hhmm, plaetzeLesen } from '../platz/logik.js';
import { DB, type Db } from '../verein.js';
import { codeGleich, neuerCode } from '../vorstand/anwesenheit-code.js';
import { berlinTag, berlinUhrzeit, plusTage } from './regeln.js';

/**
 * Club-Tour – QR-Code in der Halle: Wer den Aushang scannt und bestätigt, bekommt einen Trainingspunkt.
 *
 * Gezählt wird nur, wer scannt – auch beim Abo: Der Inhaber gilt nicht von selbst als Teilnehmer (Torsten, 01.01.2027).
 *  - Nur während die Halle belegt ist (Abo, Einzelbuchung, Mannschaft, Jugend- und Schnuppertraining), von 15 Minuten
 *    vor Beginn bis 2 Stunden nach Ende, auch über Mitternacht. Sperrzeiten und Veranstaltungen zählen nicht.
 *  - Je Abo- oder Einzelstunde bis zu 8 Bestätigungen; Training und Mannschaften ohne Grenze.
 *  - Je Mitglied einmal am Tag (Spieltag), zusammen mit Buchungen und Trainerstunden höchstens `ECHT_WOCHE` je Woche, nie doppelt für
 *    dieselbe Zeit (die Gegenrichtung prüft echt.ts).
 * Der Code beweist nicht, dass jemand gespielt hat – er ist ein Hinweis, mehr braucht das Spiel nicht. Ein weitergegebener
 * Code wird mit „Neuer Code“ ungültig. Namen anderer Personen gibt diese Datei nie heraus.
 */
export const HALLE_VOR = 15, HALLE_NACH = 120, HALLE_MAX = 8;
export type HallenArt = 'Abo' | 'Einzelstunde' | 'Mannschaft' | 'Training';
export interface HallenZeit { /** Tag|Platz|von|bis */ id: string; /** Spieltag */ tag: string; platz: string; von: string; bis: string; art: HallenArt }

const GRUPPE = /TRAINING|MANNSCHAFT/i;
const min = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const halleLink = (url: string, code: string) => `${url.replace(/\/+$/, '')}/tco/tour/halle?c=${encodeURIComponent(code)}`;

// ---------- Code des Aushangs ----------
const codeLesen = async (db: Db) => (await db`select code, seit, von from tco.tour_halle_code`)[0] as { code: string; seit: Date; von: string | null } | undefined;
async function codePruefen(db: Db, code: string): Promise<void> {
  const c = await codeLesen(db);
  if (!c || !codeGleich(c.code, code)) throw new BusinessError('Dieser QR-Code gilt nicht (mehr). Bitte scanne den Aushang in der Halle.', 404);
}
export async function aushangLesen(db: Db = DB) {
  const [c, portal] = await Promise.all([codeLesen(db), portalUrl()]);
  const link = c && portal ? halleLink(portal, c.code) : null;
  return {
    portal_fehlt: !portal, seit: c?.seit ?? null, von: c?.von ?? null, link,
    qr: link ? `data:image/svg+xml;base64,${Buffer.from(await QRCode.toString(link, { type: 'svg', errorCorrectionLevel: 'M', margin: 0 })).toString('base64')}` : null,
  };
}
/** Aushang als PDF (A4, randlos): fertiges Bild, darüber der gültige QR-Code; Platz wie in scripts/club-tour-aushang/aushang.cjs */
export async function aushangPdf(db: Db = DB): Promise<Buffer> {
  const { link } = await aushangLesen(db);
  if (!link) throw new BusinessError('Es gibt noch keinen QR-Code. Bitte erzeuge ihn zuerst.');
  const p = new Pdf({ title: 'Aushang Club-Tour', lang: 'de-DE' });
  p.newPage();
  p.image(await readFile(path.join(APP_ROOT, 'modules', 'tco', 'server', 'assets', 'aushang-club-tour.jpg')), 0, 0, 210, 297);
  p.qr(link, 20, 98, 68);
  return p.render();
}
/** neuer Code – der bisherige Aushang gilt damit nicht mehr */
export async function codeNeu(tx: Db, wer: string): Promise<void> {
  await tx`insert into tco.tour_halle_code (code, von) values (${neuerCode()}, ${wer})
           on conflict (id) do update set code = excluded.code, seit = now(), von = excluded.von`;
}
/** Code aus einem Foto des Aushangs (Knopf „QR-Code scannen“ in der App) */
export async function codeAusFoto(bild: Buffer): Promise<string> {
  let c: string | null = null;
  await qrLesen(bild, (t) => {
    try { const u = new URL(t); if (u.pathname.endsWith('/tco/tour/halle')) c = u.searchParams.get('c'); } catch { /* kein Link */ }
    return !!c;
  });
  if (!c) throw new BusinessError('Auf dem Foto ist kein QR-Code der Club-Tour zu erkennen. Bitte fotografiere ihn noch einmal, gerade und aus der Nähe.');
  return c;
}

// ---------- Hallenzeiten ----------
/** belegte Hallenzeiten, die gerade zum Bestätigen offen sind */
export async function hallenZeiten(db: Db, jetzt: Date): Promise<HallenZeit[]> {
  const heute = berlinTag(jetzt), gestern = plusTage(heute, -1), m = min(berlinUhrzeit(jetzt));
  const hallen = (await plaetzeLesen(db, true)).filter((p) => p.art === 'HALLE');
  if (!hallen.length) return [];
  const offen = (await belegungLesen(db, hallen, gestern, heute)).filter((b) => {
    const j = b.datum === gestern ? m + 1440 : m; // die Stunde von gestern Abend bleibt nach Mitternacht offen
    return !b.reserviert && j >= b.von - HALLE_VOR && j <= b.bis + HALLE_NACH
    && (b.fest ? b.fest.art === 'TRAINING' || b.fest.art === 'SCHNUPPER' : b.status === '1' || b.status === '3');
  });
  const bids = offen.filter((b) => b.bid).map((b) => b.bid);
  const gruppen = new Set(bids.length ? (await db`select distinct bid from tco.bookings where bid = any(${bids}::text[]) and datum between ${gestern}::date and ${heute}::date and gruppe_id is not null`).map((r) => r.bid as string) : []);
  const je = new Map<string, HallenZeit>();
  for (const b of offen) {
    const tag = b.datum, von = hhmm(b.von), bis = hhmm(b.bis), id = `${tag}|${b.platzId}|${von}|${bis}`;
    const art: HallenArt = b.fest || /TRAINING/i.test(b.kunde) ? 'Training' : gruppen.has(b.bid) || GRUPPE.test(b.kunde) ? 'Mannschaft' : b.status === '3' ? 'Abo' : 'Einzelstunde';
    if (!je.has(id)) je.set(id, { id, tag, platz: b.platz || hallen.find((p) => p.id === b.platzId)?.name || 'Halle', von, bis, art });
  }
  return [...je.values()].sort((a, b) => a.tag.localeCompare(b.tag) || a.von.localeCompare(b.von) || a.platz.localeCompare(b.platz));
}
/** überschneidet die Hallenzeit `quelle` (Tag|Platz|von|bis) den Termin von–bis am selben Tag? */
export function ueberschneidet(quelle: string, tag: string, von: string, bis: string): boolean {
  const [t, , v, b] = quelle.split('|'), ende = (x: string) => (x === '00:00' ? 1440 : min(x));
  return t === tag && min(v) < ende(bis) && ende(b) > min(von);
}

// ---------- Seite nach dem Scannen ----------
async function stand(db: Db, spielerId: string, tag: string) {
  const woche = montag(new Date(`${tag}T00:00:00Z`));
  const l = await db`select art, quelle, tag::text as tag from tco.tour_echt where spieler_id = ${spielerId} and art in ('buchung', 'trainer', 'halle')
                      and tag >= ${woche}::date and tag < ${plusTage(woche, 7)}::date`;
  return { woche: l.length, amTag: l.filter((z) => z.tag === tag) as unknown as { art: string; quelle: string }[] };
}
export async function scanLesen(code: string, spieler: { id: string; name: string } | null, jetzt: Date, db: Db = DB) {
  await codePruefen(db, code);
  const alle = await hallenZeiten(db, jetzt), heute = berlinTag(jetzt);
  // gezählt wird am Spieltag: kurz nach Mitternacht kann das noch gestern sein (und in der Nacht zum Montag die alte Woche)
  const tage = new Map<string, Awaited<ReturnType<typeof stand>>>();
  if (spieler) for (const tag of new Set([...alle.map((z) => z.tag), heute])) tage.set(tag, await stand(db, spieler.id, tag));
  const fertig = (tag: string) => !!tage.get(tag)?.amTag.some((z) => z.art === 'halle');
  const zeiten = alle.filter((z) => !fertig(z.tag));
  return {
    spieler: spieler?.name ?? null, zeiten, woche: tage.get((zeiten[0] ?? alle[0])?.tag ?? heute)?.woche ?? 0, hoechstens: ECHT_WOCHE,
    bestaetigt: !zeiten.length && [...tage.keys()].some(fertig),
  };
}
export async function scanBestaetigen(tx: Db, code: string, spielerId: string, zeitId: string, jetzt: Date): Promise<{ woche: number; hoechstens: number }> {
  await codePruefen(tx, code);
  const z = (await hallenZeiten(tx, jetzt)).find((x) => x.id === zeitId);
  if (!z) throw new BusinessError(`Diese Hallenzeit lässt sich nicht (mehr) bestätigen. Das geht von ${HALLE_VOR} Minuten vor Beginn bis ${HALLE_NACH / 60} Stunden nach dem Ende.`);
  const tag = z.tag;
  // erst die Hallenzeit, dann der Spieler: zwei gleichzeitige Bestätigungen überschreiten weder die 8 noch den Deckel je Woche
  await tx`select pg_advisory_xact_lock(hashtext(${`tco.tour.halle|${z.id}`}))`;
  const [da] = await tx`select 1 from tco.tour_spieler where id = ${spielerId} for update`;
  if (!da) throw new BusinessError('Lege zuerst deinen Tour-Spieler an.');
  const s = await stand(tx, spielerId, tag);
  if (s.amTag.some((x) => x.art === 'halle')) throw new BusinessError('Du hast für diesen Tag schon bestätigt. Der QR-Code zählt einmal am Tag.');
  // Buchung (BID|Tag|von) und Trainerstunde (Tag|von) enden mit dem Beginn: liegt er in dieser Hallenzeit, ist sie schon gutgeschrieben
  if (s.amTag.some((x) => { const v = x.quelle.split('|').pop()!; return v >= z.von && min(v) < (min(z.bis) || 1440); })) throw new BusinessError('Diese Stunde ist dir schon gutgeschrieben.');
  if (s.woche >= ECHT_WOCHE) throw new BusinessError(`Du hast diese Woche schon alle ${ECHT_WOCHE} Punkte aus echtem Tennis. Ab Montag zählt es wieder.`);
  if (z.art === 'Abo' || z.art === 'Einzelstunde') {
    const [n] = await tx`select count(*)::int as n from tco.tour_echt where art = 'halle' and quelle = ${z.id}`;
    if ((n.n as number) >= HALLE_MAX) throw new BusinessError(`Für diese Stunde haben schon ${HALLE_MAX} Personen bestätigt. Mehr sind nicht möglich.`);
  }
  await tx`insert into tco.tour_echt (spieler_id, art, quelle, tag, text, punkte)
           values (${spielerId}, 'halle', ${z.id}, ${tag}::date, ${`In der Halle gespielt: ${tag.slice(8, 10)}.${tag.slice(5, 7)}. ${z.von} Uhr (${z.art})`}, 1)`;
  await tx`update tco.tour_spieler set punkte_frei = punkte_frei + 1 where id = ${spielerId}`;
  return { woche: s.woche + 1, hoechstens: ECHT_WOCHE };
}
