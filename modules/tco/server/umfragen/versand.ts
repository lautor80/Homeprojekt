import { mailVerfuegbar } from '../../../../server/src/lib/mail.js';
import { benachrichtigen } from '../../../../server/src/lib/benachrichtigung.js';
import { pushAnBenutzer, pushStill } from '../../../../server/src/lib/push.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { addTage, dat, heute } from '../format.js';
import { mailSenden } from '../kommunikation.js';
import { mailtextFuellen } from '../mailtexte.js';
import { PUSH } from '../push.js';
import { aufzaehlung } from '../rundschreiben/empfaenger.js';
import { versandPause } from '../rundschreiben/versand.js';
import { DB, vereinLesen } from '../verein.js';
import { umfrageLesen, zugangErzeugen, type Umfrage } from './daten.js';
import { erinnerungFaellig } from './logik.js';

/**
 * Umfragen: Einladung und Erinnerung per E-Mail (je Adresse eine E-Mail, darin ein persönlicher Link je Person – Familien mit
 * gemeinsamer Adresse), dazu Push und Meldung unter der Glocke für Eingeladene mit Portalzugang. Der Lauf zum Job
 * „tco.umfragen.lauf“ holt offene Einladungen nach, erinnert vor Fristende und beendet abgelaufene Umfragen.
 * Alles hier läuft außerhalb der Transaktion und scheitert je Empfänger still mit Vermerk an der Teilnahme.
 */
type Warner = { warn: (o: unknown, t?: string) => void };
export type Anlass = 'EINLADUNG' | 'ERINNERUNG';
const MAILTEXT: Record<Anlass, string> = { EINLADUNG: 'umfrage.einladung', ERINNERUNG: 'umfrage.erinnerung' };
/** so oft versucht der Lauf eine fehlgeschlagene Einladung */
export const VERSUCHE_MAX = 3;
export const umfragePfad = (k: string) => `/umfrage?k=${encodeURIComponent(k)}`;
export const meinPfad = (teilnahmeId: number) => `/tco/meine-umfragen?t=${teilnahmeId}`;

const laeufe = new Map<string, Promise<{ gesendet: number; hinweise: string[] }>>();

/** Einladung bzw. Erinnerung senden; läuft je Umfrage und Anlass nur einmal gleichzeitig */
export function senden(id: number, anlass: Anlass, von: string, log: Warner): Promise<{ gesendet: number; hinweise: string[] }> {
  const k = `${id}:${anlass}`;
  const lauf = laeufe.get(k);
  if (lauf) return lauf;
  const p = sendenLauf(id, anlass, von, log).finally(() => laeufe.delete(k));
  laeufe.set(k, p);
  return p;
}
export const versandWarten = async () => { await Promise.all([...laeufe.values()]); };

async function sendenLauf(id: number, anlass: Anlass, von: string, log: Warner): Promise<{ gesendet: number; hinweise: string[] }> {
  const u = await umfrageLesen(DB, id);
  const hinweise: string[] = [];
  if (u.status !== 'LAEUFT') return { gesendet: 0, hinweise };
  const teilnahmen = anlass === 'EINLADUNG'
    ? await DB`select id, adrnr, benutzer_id::text as benutzer_id, name, email from tco.umfrage_teilnahme
                where umfrage_id = ${id} and eingeladen_am is null and einladung_versuche < ${VERSUCHE_MAX} order by id`
    : await DB`select id, adrnr, benutzer_id::text as benutzer_id, name, email from tco.umfrage_teilnahme
                where umfrage_id = ${id} and not beantwortet order by id`;
  if (!teilnahmen.length) return { gesendet: 0, hinweise };

  // Glocke und Push für Eingeladene mit Portalzugang (eigener Benutzer oder der der Eltern)
  await imPortalMelden(u, anlass, teilnahmen.map((t) => ({ id: t.id as number, adrnr: t.adrnr as string | null, benutzer_id: t.benutzer_id as string | null })));

  const mail = await mailVerfuegbar();
  const portal = (await portalUrl()) ?? '';
  const ohneVersand = !mail ? 'Der E-Mail-Versand ist nicht eingerichtet.' : !portal ? 'Die Adresse des Portals ist nicht eingestellt – ohne sie gibt es keinen Link.' : null;
  const mitMail = teilnahmen.filter((t) => t.email);
  if (ohneVersand) {
    if (anlass === 'EINLADUNG' && mitMail.length) {
      await DB`update tco.umfrage_teilnahme set einladung_fehler = ${ohneVersand}, einladung_versuche = ${VERSUCHE_MAX} where id = any(${mitMail.map((t) => t.id as number)})`;
    }
    return { gesendet: 0, hinweise: mitMail.length ? [`${ohneVersand} Eingeladen wurde nur im Portal.`] : [] };
  }
  const v = await vereinLesen();
  const gruppen = new Map<string, { email: string; t: typeof teilnahmen }>();
  for (const t of mitMail) {
    const k = (t.email as string).toLowerCase();
    gruppen.set(k, { email: t.email as string, t: [...(gruppen.get(k)?.t ?? []), t] as typeof teilnahmen });
  }
  let gesendet = 0;
  for (const g of gruppen.values()) {
    const ids = g.t.map((t) => t.id as number);
    let fehler: string | null = null;
    try {
      const links: string[] = [];
      for (const t of g.t) {
        const url = `${portal}${umfragePfad(await zugangErzeugen(DB, t.id as number))}`;
        links.push(g.t.length > 1 ? `Für ${vorname(t.name as string)}: ${url}` : url);
      }
      const werte: Record<string, string> = {
        Namen: aufzaehlung(g.t.map((t) => vorname(t.name as string))), Titel: u.titel, Einleitung: u.einleitung, Frist: dat(u.frist),
        Anonym: u.anonym ? 'Die Umfrage ist anonym: Der Vorstand sieht nicht, was du antwortest – nur, dass du teilgenommen hast.' : 'Die Umfrage ist namentlich: Der Vorstand sieht deine Antworten mit deinem Namen.',
        Links: links.join('\n'),
      };
      const m = await mailtextFuellen(DB, v, MAILTEXT[anlass], werte);
      const r = await mailSenden(v, { modus: 'senden', anwendung: 'Umfragen', objekt: `UMFRAGE:${id}`, an: g.email, betreff: m.betreff, text: m.text, benutzer: von, anhaenge: [], persoenlich: false });
      if (r.status !== 'gesendet') fehler = r.fehler || r.hinweis || `Der Versand meldet „${r.status}“.`;
    } catch (e) {
      fehler = (e as Error).message || 'Versand fehlgeschlagen';
      log.warn({ umfrage: id, err: fehler }, 'Umfrage: E-Mail nicht gesendet');
    }
    if (fehler) hinweise.push(`${g.email}: ${fehler}`);
    else gesendet++;
    if (anlass === 'EINLADUNG') {
      await DB`update tco.umfrage_teilnahme set einladung_versuche = einladung_versuche + 1, einladung_fehler = ${fehler ? fehler.slice(0, 1000) : null},
                     eingeladen_am = ${fehler ? null : new Date()} where id = any(${ids})`;
    } else if (!fehler) {
      await DB`update tco.umfrage_teilnahme set erinnert_am = now() where id = any(${ids})`;
    }
    const pause = versandPause();
    if (pause) await new Promise((ok) => setTimeout(ok, pause));
  }
  return { gesendet, hinweise };
}

const vorname = (name: string) => name.split(' ')[0] || name;

async function imPortalMelden(u: Umfrage, anlass: Anlass, t: { id: number; adrnr: string | null; benutzer_id: string | null }[]): Promise<void> {
  const adrnrs = t.filter((x) => x.adrnr).map((x) => x.adrnr as string);
  // Benutzer des Mitglieds selbst und der Eltern (Zahler)
  const zuordnung = adrnrs.length ? await DB`
    select mb.benutzer_id::text as benutzer_id, m.adrnr from tco.mitglieder m
      join tco.mitglied_benutzer mb on mb.adrnr = m.adrnr or mb.adrnr = m.adrnrkih
     where m.adrnr = any(${adrnrs})` : [];
  const empfaenger = new Map<string, number>();
  for (const x of t) {
    if (x.benutzer_id) empfaenger.set(x.benutzer_id, x.id);
    for (const z of zuordnung.filter((r) => r.adrnr === x.adrnr)) if (!empfaenger.has(z.benutzer_id as string)) empfaenger.set(z.benutzer_id as string, x.id);
  }
  if (!empfaenger.size) return;
  const titel = anlass === 'EINLADUNG' ? `Neue Umfrage: ${u.titel}` : `Erinnerung: Umfrage „${u.titel}“`;
  const text = `Bitte bis ${dat(u.frist)} mitmachen${u.anonym ? ' (anonym)' : ''}.`;
  for (const [userId, teilnahme] of empfaenger) {
    try { await benachrichtigen(userId, { schluessel: `umfrage:${u.id}`, titel, text, pfad: meinPfad(teilnahme) }); } catch { /* Glocke ist Beigabe */ }
  }
  pushStill(() => pushAnBenutzer([...empfaenger.keys()], PUSH.umfrage, { titel, text, pfad: '/tco/meine-umfragen' }));
}

/** Job: offene Einladungen nachholen, vor Fristende erinnern, abgelaufene Umfragen beenden */
export async function umfragenLauf(von: string, log: Warner): Promise<{ eingeladen: number; erinnert: number; beendet: number; hinweise: string[] }> {
  const h = heute();
  const hinweise: string[] = [];
  let eingeladen = 0, erinnert = 0;
  const beendet = await DB`update tco.umfragen set status = 'BEENDET', beendet_am = now() where status = 'LAEUFT' and frist < ${h}::date returning id, titel, erstellt_von`;
  for (const r of await DB`select distinct umfrage_id from tco.umfrage_teilnahme t join tco.umfragen u on u.id = t.umfrage_id
                            where u.status = 'LAEUFT' and t.eingeladen_am is null and t.email is not null and t.einladung_versuche < ${VERSUCHE_MAX}`) {
    const e = await senden(r.umfrage_id as number, 'EINLADUNG', von, log);
    eingeladen += e.gesendet;
    hinweise.push(...e.hinweise);
  }
  for (const r of await DB`select id, status, to_char(frist, 'YYYY-MM-DD') as frist, erinnerung, erinnert_am from tco.umfragen where status = 'LAEUFT'`) {
    if (!erinnerungFaellig({ status: 'LAEUFT', frist: r.frist as string | null, erinnerung: !!r.erinnerung, erinnert_am: r.erinnert_am ? String(r.erinnert_am) : null }, h, addTage)) continue;
    const e = await senden(r.id as number, 'ERINNERUNG', von, log);
    await DB`update tco.umfragen set erinnert_am = now() where id = ${r.id}`;
    erinnert += e.gesendet;
    hinweise.push(...e.hinweise);
  }
  return { eingeladen, erinnert, beendet: beendet.length, hinweise };
}
