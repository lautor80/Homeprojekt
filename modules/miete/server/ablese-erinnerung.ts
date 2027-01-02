import type { JobDef } from '../../../server/src/job-typen.js';
import type { PushArt } from '../../../server/src/lib/push.js';
import { benutzerMitRecht, pushAnBenutzer } from '../../../server/src/lib/push.js';
import { heute as tagHeute } from '../../../server/src/datum.js';
import { faelligkeit } from '../../../server/src/zaehlerstand.js';
import { haeuserLesen, zaehlerLesen } from './daten.js';
import { MEINE, bereichFuerBenutzer, sichtZeiten, zaehlerSichtbar } from './zugriff.js';

/**
 * Monatliche Erinnerung an die Zählerstände (20.12.2026, Torsten): am 1. jedes Monats eine Push-Nachricht an jeden, der
 * Zählerstände erfassen darf (miete.zaehler:edit) – mit seinen Zählern, also nur seine Häuser bzw. Wohnungen
 * (miete.zugriff) – sofern für einen seiner aktiven Zähler seit dem 25. des Vormonats kein Stand erfasst ist. Zähler mit
 * Ableseintervall (02.01.2027) erst, wenn sie fällig sind: Ein jährlich abgelesener Zähler meldet sich nicht jeden Monat.
 */
export const ABLESUNG_ART = 'miete:ABLESUNG';
const RECHT = 'miete.zaehler:edit';

export const ABLESUNG_PUSH: PushArt[] = [
  { id: ABLESUNG_ART, gruppe: 'Vermietung', text: 'Erinnerung am Monatsersten: Zählerstände erfassen', recht: RECHT },
];

/** ab diesem Tag zählt eine Ablesung für den Monatswechsel: der 25. des Vormonats */
export function stichtag(heute: string): string {
  const [j, m] = heute.split('-').map(Number);
  const vj = m === 1 ? j - 1 : j, vm = m === 1 ? 12 : m - 1;
  return `${vj}-${String(vm).padStart(2, '0')}-25`;
}

export interface Erinnerung { userId: string; zaehler: { haus_id: number; bezeichnung: string }[] }

/** wer an welche Zähler erinnert wird (ohne Versand) */
export async function erinnerungen(heute = tagHeute()): Promise<Erinnerung[]> {
  const ab = stichtag(heute);
  const haeuser = await haeuserLesen();
  const offen = (await Promise.all(haeuser.map(async (h) => (await zaehlerLesen(h.id))
    .filter((z) => z.aktiv && !z.ablesungen.some((a) => a.datum >= ab) && (faelligkeit(z.ablesungen.at(-1)?.datum, z, heute).faelligAm ?? heute) <= heute)
    .map((z) => ({ haus_id: h.id, einheit_id: z.einheit_id, bezeichnung: z.bezeichnung }))))).flat();
  if (!offen.length) return [];
  const out: Erinnerung[] = [];
  // Mieter ohne Zuordnung sehen nichts – und werden nicht an die Zähler aller erinnert
  const pfleger = new Set(await benutzerMitRecht('miete.stammdaten:edit'));
  const mieter = new Set((await benutzerMitRecht(MEINE)).filter((u) => !pfleger.has(u)));
  for (const userId of await benutzerMitRecht(RECHT)) {
    const b = await bereichFuerBenutzer(userId);
    if (!b && mieter.has(userId)) continue;
    const seine = offen.filter((z) => !b || (b.has(z.haus_id) && zaehlerSichtbar(b.get(z.haus_id)!, z.einheit_id)
      // Mieter nur, solange sie dort wohnen
      && (sichtZeiten(b.get(z.haus_id)!, z.einheit_id)?.some((x) => x.von <= heute && (!x.bis || x.bis >= heute)) ?? true)));
    if (seine.length) out.push({ userId, zaehler: seine.map(({ haus_id, bezeichnung }) => ({ haus_id, bezeichnung })) });
  }
  return out;
}

export const ABLESUNG_JOBS: JobDef[] = [{
  id: 'miete.ablesung.erinnerung',
  text: 'Zählerstände: Erinnerung am Monatsersten',
  beschreibung: 'Am 1. jedes Monats eine Push-Nachricht an alle, die Zählerstände erfassen dürfen – je Benutzer nur für die Zähler seiner '
    + 'Häuser bzw. Wohnungen und nur, wenn seit dem 25. des Vormonats kein Stand erfasst ist, bei Zählern mit Ableseintervall erst zur Fälligkeit. Läuft täglich, sendet aber nur am 1.; '
    + '„Jetzt ausführen“ sendet sofort.',
  bereich: 'Vermietung → Zähler',
  standardPlan: { art: 'taeglich', uhrzeit: '08:47', wochentage: [] },
  recht: RECHT,
  ausfuehren: async (ctx) => {
    const heute = tagHeute();
    if (!ctx.manuell && heute.slice(8) !== '01') { ctx.leer(); return 'Nur am Monatsersten.'; }
    const liste = await erinnerungen(heute);
    if (!liste.length) { if (!ctx.manuell) ctx.leer(); return 'Alle Zählerstände sind erfasst – keine Erinnerung nötig.'; }
    let geraete = 0;
    for (const e of liste) {
      const namen = e.zaehler.map((z) => z.bezeichnung);
      const haeuser = [...new Set(e.zaehler.map((z) => z.haus_id))];
      const n = await pushAnBenutzer([e.userId], ABLESUNG_ART, {
        titel: 'Zählerstände erfassen',
        text: `${namen.length === 1 ? 'Für einen Zähler fehlt' : `Für ${namen.length} Zähler fehlt`} der Stand zum Monatswechsel: ${namen.slice(0, 6).join(', ')}${namen.length > 6 ? ' …' : ''}`,
        pfad: haeuser.length === 1 ? `/miete/zaehler?haus=${haeuser[0]}` : '/miete/zaehler',
      });
      geraete += n;
      ctx.log(`${namen.length} Zähler offen – an ${n} Gerät(e) gesendet.`);
    }
    return `${liste.length} Benutzer erinnert (${geraete} Gerät(e) erreicht).`;
  },
}];
