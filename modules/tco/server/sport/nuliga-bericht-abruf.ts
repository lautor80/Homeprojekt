/**
 * Spielbericht aus nuLiga holen (stb.liga.nu, öffentlich, ohne Anmeldung) – zwei Wege, ein Lesecode (`nuliga-spielbericht.ts`):
 *
 * Auswärtsspiele werden im Portal nicht erfasst: Den Spielbericht trägt der Gastgeber in nuLiga ein, das Portal übernimmt
 * ihn schreibgeschützt (Status „in nuLiga“, Herkunft nuLiga) – zum Anzeigen und für die App „Rechnungen verwalten“ der Winterrunde.
 *
 *  - Job „Medenspiele aus nuLiga übernehmen“ (`auswaertsImportieren`): neue Ergebnisse und Korrekturen der letzten zwei Wochen.
 *  - Knopf „Auswärtsspiele aus nuLiga laden“ (Spieltage): dasselbe für die ganze laufende Runde (Nachholen).
 *  - Knopf „Jetzt aus nuLiga laden“ im Spielbericht (`jetztLaden`): einzeln, sofort nach dem Spiel.
 *
 * Adressen werden immer selbst gebaut (fester Rechner stb.liga.nu), nie einer Adresse aus einer Seite gefolgt.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { holen, type NuligaStand } from '../kalender/nuliga-abgleich.js';
import { eigenerVerein, istHeimspiel } from '../kalender/nuliga-mannschaften.js';
import { NULIGA_BASIS, NULIGA_CLUB, begegnungenLesen, deDatum, mannschaftenLesen, type NuBegegnung } from '../kalender/nuliga-spielplan.js';
import type { ListenSpieler, Vorschlag } from './bogen-erkennung.js';
import { ligaAusgeschrieben } from './meldeliste.js';
import { begegnungFinden, berichtUrl, spielberichtLesen, vorschlagAusNuliga } from './nuliga-spielbericht.js';
import { berichtLesen, nuligaBerichtSpeichern } from './spielbericht.js';
import { berichtLeer, berichtWerten, leererBericht, type SbDaten } from './spielbericht-logik.js';

type Holen = typeof holen;
type Bericht = Awaited<ReturnType<typeof berichtLesen>>;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

const meldeliste = (s: Bericht['heim']): ListenSpieler[] => s.spieler.filter((p) => p.rang != null)
  .map((p) => ({ rang: p.rang!, vorname: p.vorname, nachname: p.nachname, id_nr: p.id_nr, mannschaft: p.mannschaft ?? null }));

/**
 * Begegnung eines Spieltags in nuLiga suchen: zuerst die Seite „Begegnungen“ des Vereins (laufende Runde), sonst je
 * Mannschaft die Suche für genau diesen Tag (passende Altersklasse zuerst, höchstens 30 Anfragen).
 */
export async function begegnungSuchen(
  st: { datum: string; nr: string; liga: string; heim: string; gast: string }, clubs: string[] = [NULIGA_CLUB], lade: Holen = holen, wartenMs = 250,
): Promise<NuBegegnung | null> {
  let ohneBericht: NuBegegnung | null = null;
  const pruefen = (html: string) => {
    const b = begegnungFinden(begegnungenLesen(html), st);
    if (b && !b.meeting) ohneBericht = b;
    return b?.meeting ? b : null;
  };
  const liga = ligaAusgeschrieben(st.liga).toLowerCase();
  let anfragen = 0;
  for (const club of clubs) {
    const seite = `${NULIGA_BASIS}?club=${encodeURIComponent(club)}`;
    const start = await lade(undefined, seite);
    const b = pruefen(start);
    if (b) return b;
    if (ohneBericht) continue;   // Begegnung steht dort, nur noch ohne Ergebnis
    const mannschaften = mannschaftenLesen(start).sort((x, y) => Number(liga.includes(y.altersklasse.toLowerCase())) - Number(liga.includes(x.altersklasse.toLowerCase())));
    for (const m of mannschaften) {
      if (anfragen >= 30) break;
      anfragen++;
      await pause(wartenMs);
      const body = new URLSearchParams({
        club, searchType: '1', searchTimeRangeFrom: deDatum(st.datum), searchTimeRangeTo: deDatum(st.datum), selectedTeamId: m.id, searchMeetings: 'Suchen',
      });
      let html: string;
      try { html = await lade({ method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }, seite); } catch { continue; }
      const t = pruefen(html);
      if (t) return t;
      if (ohneBericht) break;
    }
  }
  return ohneBericht;
}

/** Spielbericht-Seite laden und als Vorschlag für die Maske aufbereiten */
export async function vorschlagAusMeeting(b: Bericht, meeting: string, aktuell: SbDaten, lade: Holen = holen): Promise<Vorschlag> {
  const nu = spielberichtLesen(await lade(undefined, berichtUrl(meeting)));
  if (!nu) throw new BusinessError('Der Spielbericht in nuLiga enthält keine lesbaren Spiele (Seite geändert oder Begegnung ohne Einzelergebnisse).');
  if (nu.datum && nu.datum !== b.spieltag.datum) {
    throw new BusinessError(`Der gefundene nuLiga-Spielbericht ist vom ${deDatum(nu.datum)}, der Spieltag im Portal vom ${deDatum(b.spieltag.datum)} – nichts übernommen.`);
  }
  return vorschlagAusNuliga(nu, meldeliste(b.heim), meldeliste(b.gast), aktuell, { heim: b.spieltag.heim, gast: b.spieltag.gast });
}

/** Begegnung eines Spieltags in nuLiga suchen und den Spielbericht als Daten lesen (Fehler als verständliche Meldung) */
export async function vorschlagHolen(b: Bericht, aktuell: SbDaten, clubs: string[] = [NULIGA_CLUB], lade: Holen = holen, wartenMs = 250): Promise<Vorschlag & { meeting: string }> {
  let nb: NuBegegnung | null;
  try {
    nb = await begegnungSuchen(b.spieltag, clubs, lade, wartenMs);
  } catch (e) {
    throw new BusinessError(`nuLiga ist gerade nicht erreichbar (${(e as Error).message}) – bitte später noch einmal versuchen.`);
  }
  const spiel = `${b.spieltag.heim} – ${b.spieltag.gast} am ${deDatum(b.spieltag.datum)}`;
  if (!nb) throw new BusinessError(`Die Begegnung ${spiel} wurde in nuLiga nicht gefunden (verlegt oder anderer Mannschaftsname?).`);
  if (!nb.meeting) throw new BusinessError(`In nuLiga steht für ${spiel} noch kein Spielbericht – der Gastgeber muss das Ergebnis zuerst eintragen.`);
  try {
    return { ...await vorschlagAusMeeting(b, nb.meeting, aktuell, lade), meeting: nb.meeting };
  } catch (e) {
    if (e instanceof BusinessError) throw e;
    throw new BusinessError(`Der Spielbericht konnte nicht aus nuLiga geladen werden (${(e as Error).message}).`);
  }
}

/** Hinweise der Übernahme als Text am Bericht (null = keine) */
export function importHinweis(v: Vorschlag): string | null {
  return v.hinweise.length ? v.hinweise.map((x) => `${x.bereich}: ${x.text}`).join(' · ').slice(0, 900) : null;
}

/** Ergebnis als Text, z. B. „7:7“ */
const punkteText = (d: SbDaten) => { const p = berichtWerten(d).summe.punkte; return `${p[0]}:${p[1]}`; };

/** Knopf „Jetzt aus nuLiga laden“ im Spielbericht eines Auswärtsspiels: lesen und gleich speichern */
export async function jetztLaden(db: Db, id: number, clubs: string[], wer: string, imTx: <T>(fn: (tx: Db) => Promise<T>) => Promise<T>, lade: Holen = holen): Promise<string> {
  const b = await berichtLesen(db, id);
  if (b.quelle === 'portal' && b.gespeichert && b.status !== 'entwurf') {
    throw new BusinessError('Zu diesem Spiel gibt es schon einen im Portal eingereichten Spielbericht – er wird nicht überschrieben.');
  }
  if (!b.auswaerts && b.quelle === 'portal' && b.gespeichert && !berichtLeer(b.daten)) {
    throw new BusinessError('Zu diesem Heimspiel ist im Portal schon etwas erfasst – er wird nicht aus nuLiga überschrieben.');
  }
  const v = await vorschlagHolen(b, leererBericht(b.daten.format), clubs, lade);
  const r = await imTx((tx) => nuligaBerichtSpeichern(tx, id, v.daten, v.meeting, importHinweis(v), wer));
  const t = `${b.spieltag.heim} – ${b.spieltag.gast} (${punkteText(v.daten)})`;
  return r === 'gleich' ? `Spielbericht ${t} ist bereits auf dem Stand von nuLiga.`
    : `Spielbericht ${t} aus nuLiga ${r === 'neu' ? 'übernommen' : 'aktualisiert'}.${v.hinweise.length ? ` ${v.hinweise.length} Hinweis(e) – bitte ansehen.` : ''}`;
}

export interface ImportErgebnis { neu: number; geaendert: number; gleich: number; uebersprungen: number }

/**
 * Spielberichte aus nuLiga übernehmen (Job und Knopf „Spielberichte aus nuLiga laden“), nur gespielte Begegnungen (bis
 * heute). Auswärtsspiele: wenn es noch keinen Bericht gibt, der Bericht schon aus nuLiga stammt (Korrekturen) oder ein
 * Entwurf im Portal liegt. Heimspiele: nur wenn im Portal noch nichts erfasst ist (kein Bericht oder leerer Entwurf). Nie: im
 * Portal eingereichte Berichte. Verrechnete Spieltage: nur Korrekturen am Ergebnis eines Berichts aus nuLiga, solange die Einsätze unserer
 * Spieler gleich bleiben (geprüft in `nuligaBerichtSpeichern`). `abDatum`: ältere Begegnungen werden nicht mehr nachgezogen (Job: zwei Wochen).
 */
export async function auswaertsImportieren(
  db: Db, stand: Pick<NuligaStand, 'spiele'>, heute: string, imTx: <T>(fn: (tx: Db) => Promise<T>) => Promise<T>,
  log: (t: string, stufe?: 'info' | 'warnung') => void, opt: { stammName?: string | null; abDatum?: string; wer?: string; lade?: Holen; wartenMs?: number } = {},
): Promise<ImportErgebnis> {
  const { stammName = null, abDatum = '0000-00-00', wer = 'nuLiga-Abgleich', lade = holen, wartenMs = 300 } = opt;
  const eigen = new Map<string, string | null>();
  for (const c of new Set(stand.spiele.map((x) => x.club ?? NULIGA_CLUB))) {
    eigen.set(c, eigenerVerein(stand.spiele.filter((x) => (x.club ?? NULIGA_CLUB) === c).map((x) => x.b), c === NULIGA_CLUB ? stammName : null));
  }
  const e: ImportErgebnis = { neu: 0, geaendert: 0, gleich: 0, uebersprungen: 0 };
  const gesehen = new Set<string>();
  for (const x of stand.spiele) {
    const { b } = x;
    if (!b.meeting || b.entfaellt || b.datum > heute || b.datum < abDatum || gesehen.has(b.meeting)) continue;
    gesehen.add(b.meeting);
    // Heimspiele nur, wenn im Portal noch nichts erfasst ist (z. B. direkt in nuLiga oder vom SG-Partner eingetragen)
    const heim = istHeimspiel(b, eigen.get(x.club ?? NULIGA_CLUB) ?? null);
    const spiel = `${b.heim} – ${b.gast} (${deDatum(b.datum)})`;
    const [st] = await db`
      select s.id, s.verrechnet_am, r.status, r.quelle, r.daten from tco.sb_spieltage s left join tco.sb_berichte r on r.spieltag_id = s.id
       where s.datum = ${b.datum} and lower(s.heim) = lower(${b.heim.replace(/\s+/g, ' ').trim()}) and lower(s.gast) = lower(${b.gast.replace(/\s+/g, ' ').trim()}) limit 1`;
    if (!st) { log(`Spielberichte: ${spiel} – kein Spieltag im Portal, nicht übernommen`); e.uebersprungen++; continue; }
    if (st.verrechnet_am && st.quelle === 'portal') { e.uebersprungen++; continue; }
    if (heim && st.quelle === 'portal' && (st.status !== 'entwurf' || !berichtLeer(st.daten as SbDaten))) continue;
    if (st.quelle === 'portal' && st.status !== 'entwurf') {
      log(`Spielberichte: ${spiel} – im Portal bereits eingereicht, nicht aus nuLiga überschrieben`, 'warnung');
      e.uebersprungen++; continue;
    }
    try {
      const bericht = await berichtLesen(db, st.id as number);
      const v = await vorschlagAusMeeting(bericht, b.meeting, leererBericht(bericht.daten.format), lade);
      const r = await imTx((tx) => nuligaBerichtSpeichern(tx, st.id as number, v.daten, b.meeting!, importHinweis(v), wer));
      e[r]++;
      if (r !== 'gleich') log(`Spielberichte: ${spiel} aus nuLiga ${r === 'neu' ? 'übernommen' : 'aktualisiert'} (${punkteText(v.daten)})${v.hinweise.length ? `, ${v.hinweise.length} Hinweis(e)` : ''}`);
    } catch (err) {
      e.uebersprungen++;
      log(`Spielberichte: ${spiel} nicht aus nuLiga übernommen – ${(err as Error).message}`, 'warnung');
    }
    await pause(wartenMs);
  }
  return e;
}

export const importText = (e: ImportErgebnis) =>
  `${e.neu} Spielbericht(e) aus nuLiga übernommen, ${e.geaendert} aktualisiert, ${e.gleich} unverändert${e.uebersprungen ? `, ${e.uebersprungen} übersprungen (siehe Protokoll)` : ''}.`;
