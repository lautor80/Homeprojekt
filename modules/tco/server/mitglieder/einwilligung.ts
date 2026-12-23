/**
 * Foto-Einwilligung nachholen (23.12.2026, docs/tco/mitglieder.md): Wer nie gefragt wurde, antwortet einmal
 *  - im Portal: Frage nach der Anmeldung (web/mitglieder/FotoWaechter.tsx) oder
 *  - über den persönlichen Link aus der E-Mail, ohne Anmeldung (/foto-einwilligung?k=…).
 * Die Einwilligung selbst bleibt das Feld „Verwendung Bild/Name“ im Mitgliedsstamm (checkbox2), das auch „Veröffentlichen“
 * prüft. Auch ein Nein ist eine Antwort – danach fragt das Portal nicht wieder. Ändern geht jederzeit unter „Meine Daten“.
 * Für Minderjährige antwortet die Person, die für sie zahlt (Eltern), nie das Kind selbst.
 */
import crypto from 'node:crypto';
import { BusinessError } from '../../../../server/src/errors.js';
import { mailVerfuegbar } from '../../../../server/src/lib/mail.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { heute } from '../format.js';
import { mailSenden } from '../kommunikation.js';
import { mailtextFuellen } from '../mailtexte.js';
import { aufzaehlung } from '../rundschreiben/empfaenger.js';
import { versandPause } from '../rundschreiben/versand.js';
import { DB, vereinLesen, type Db } from '../verein.js';
import { einwilligungMerken, type EinwilligungQuelle } from './logik.js';

/** so lange nach einer Anfrage per E-Mail wird dieselbe Person nicht erneut angeschrieben */
export const ABSTAND_TAGE = 14;
const hashVon = (k: string) => crypto.createHash('sha256').update(k).digest('hex');
/** Aktiv wie in der Mitgliederliste; offen = kein „J“ im Stamm und noch keine Antwort */
const OFFEN = (db: Db) => db`m.eintritt is not null and m.austritt is null and coalesce(trim(m.checkbox2), '') <> 'J'
  and not exists (select 1 from tco.bild_einwilligung b where b.adrnr = m.adrnr)`;
const MINDERJAEHRIG = (db: Db) => db`(m.geburtsdatum is not null and m.geburtsdatum > (${heute()}::date - interval '18 years'))`;
const NAME = (db: Db) => db`trim(concat_ws(' ', m.vorname, m.nachname))`;

async function antworten(tx: Db, adrnr: string, antwort: boolean, quelle: EinwilligungQuelle, von: string): Promise<void> {
  await tx`update tco.mitglieder set checkbox2 = ${antwort ? 'J' : 'N'} where adrnr = ${adrnr}`;
  await einwilligungMerken(tx, adrnr, antwort, quelle, von);
}

export interface OffenePerson { adrnr: string; name: string; ich: boolean }
/** offene Personen, für die der Benutzer antworten darf: er selbst (volljährig) und Minderjährige, für die er zahlt */
export async function offeneFuerBenutzer(db: Db, benutzerId: string): Promise<OffenePerson[]> {
  const r = await db`
    select m.adrnr, ${NAME(db)} as name, m.adrnr = mb.adrnr as ich
      from tco.mitglied_benutzer mb join tco.mitglieder m on (m.adrnr = mb.adrnr and not ${MINDERJAEHRIG(db)}) or (m.adrnrkih = mb.adrnr and m.adrnr <> mb.adrnr and ${MINDERJAEHRIG(db)})
     where mb.benutzer_id = ${benutzerId} and ${OFFEN(db)} order by 3 desc, m.geburtsdatum`;
  return r.map((x) => ({ adrnr: x.adrnr as string, name: x.name as string, ich: !!x.ich }));
}
export async function antwortImPortal(tx: Db, benutzerId: string, antwortenListe: { adrnr: string; antwort: boolean }[], von: string): Promise<string> {
  const darf = new Set((await offeneFuerBenutzer(tx, benutzerId)).map((p) => p.adrnr));
  for (const a of antwortenListe) {
    if (!darf.has(a.adrnr)) throw new BusinessError('Für diese Person kannst du hier nicht antworten.', 403);
    await antworten(tx, a.adrnr, a.antwort, 'PORTAL', von);
  }
  return 'Danke, deine Antwort ist gespeichert. Ändern kannst du sie jederzeit unter „Meine Daten“.';
}

// ---------------------------------------------------------------- Link aus der E-Mail
export async function linkLesen(db: Db, k: string) {
  const [r] = await db`select m.adrnr, coalesce(nullif(trim(m.vorname), ''), m.nachname) as vorname, ${MINDERJAEHRIG(db)} as minderjaehrig, trim(m.checkbox2) = 'J' as ja, b.am
                         from tco.bild_einwilligung_link l join tco.mitglieder m on m.adrnr = l.adrnr left join tco.bild_einwilligung b on b.adrnr = m.adrnr
                        where l.hash = ${hashVon(k)} and l.gueltig_bis > now() and m.austritt is null`;
  if (!r) throw new BusinessError('Der Link ist ungültig oder abgelaufen. Im Portal findest du die Einwilligung unter „Meine Daten“.', 404);
  return { adrnr: r.adrnr as string, vorname: r.vorname as string, minderjaehrig: !!r.minderjaehrig, antwort: r.am || r.ja ? !!r.ja : null };
}
export async function antwortUeberLink(tx: Db, k: string, antwort: boolean): Promise<string> {
  const p = await linkLesen(tx, k);
  await antworten(tx, p.adrnr, antwort, 'LINK', 'persönlicher Link');
  return antwort ? 'Danke! Deine Einwilligung ist gespeichert.' : 'Gespeichert: keine Veröffentlichung von Fotos.';
}

// ---------------------------------------------------------------- Übersicht und Versand (Mitgliederverwaltung)
export interface Zeile { adrnr: string; name: string; stand: 'JA' | 'NEIN' | 'OFFEN'; am: string | null; email: string | null; minderjaehrig: boolean; angefragt_am: string | null; fehler: string | null; anfragbar: boolean }
export async function uebersicht(db: Db): Promise<Zeile[]> {
  // Minderjährige: die E-Mail geht an die Person, die zahlt; ohne Zahler an die hinterlegte Adresse
  const r = await db`
    select m.adrnr, ${NAME(db)} as name, trim(m.checkbox2) = 'J' as ja, b.am, ${MINDERJAEHRIG(db)} as minderjaehrig, a.angefragt_am, a.fehler,
           nullif(trim(case when ${MINDERJAEHRIG(db)} and z.adrnr is not null then z.email else m.email end), '') as email
      from tco.mitglieder m left join tco.bild_einwilligung b on b.adrnr = m.adrnr left join tco.bild_einwilligung_anfrage a on a.adrnr = m.adrnr
      left join tco.mitglieder z on z.adrnr = m.adrnrkih and m.adrnrkih <> m.adrnr
     where m.eintritt is not null and m.austritt is null order by m.nachname, m.vorname`;
  const grenze = Date.now() - ABSTAND_TAGE * 86_400_000;
  return r.map((x) => {
    const stand = x.ja ? 'JA' as const : x.am ? 'NEIN' as const : 'OFFEN' as const;
    const angefragt = x.angefragt_am ? new Date(x.angefragt_am as string) : null;
    return {
      adrnr: x.adrnr as string, name: x.name as string, stand, am: x.am ? new Date(x.am as string).toISOString() : null, email: (x.email as string | null) ?? null,
      minderjaehrig: !!x.minderjaehrig, angefragt_am: angefragt?.toISOString() ?? null, fehler: (x.fehler as string | null) ?? null,
      anfragbar: stand === 'OFFEN' && !!x.email && (!angefragt || angefragt.getTime() < grenze),
    };
  });
}

let lauf: Promise<{ gesendet: number; fehler: number }> | null = null;
export const versandLaeuft = () => !!lauf;
export const versandWarten = async () => { await lauf; };
/** offene Mitglieder anschreiben: je Adresse eine E-Mail mit einem persönlichen Link je Person; läuft im Hintergrund */
export async function anfragenStarten(von: string): Promise<{ personen: number; mails: number }> {
  if (lauf) throw new BusinessError('Der Versand läuft noch.');
  if (!(await mailVerfuegbar())) throw new BusinessError('Der E-Mail-Versand ist nicht eingerichtet (Administration → Schnittstellen → E-Mail).');
  const portal = await portalUrl();
  if (!portal) throw new BusinessError('Die Adresse des Portals ist nicht eingestellt – ohne sie gibt es keinen Link.');
  const personen = (await uebersicht(DB)).filter((z) => z.anfragbar);
  const gruppen = new Map<string, Zeile[]>();
  for (const p of personen) gruppen.set(p.email!.toLowerCase(), [...(gruppen.get(p.email!.toLowerCase()) ?? []), p]);
  lauf = sendenLauf([...gruppen.values()], portal, von).finally(() => { lauf = null; });
  lauf.catch(() => undefined);
  return { personen: personen.length, mails: gruppen.size };
}
async function sendenLauf(gruppen: Zeile[][], portal: string, von: string) {
  const v = await vereinLesen();
  let gesendet = 0, fehler = 0;
  for (const g of gruppen) {
    let f: string | null = null;
    try {
      const vorname = (n: string) => n.split(' ')[0];
      const links: string[] = [];
      for (const p of g) {
        const k = crypto.randomBytes(24).toString('base64url');
        await DB`insert into tco.bild_einwilligung_link (hash, adrnr) values (${hashVon(k)}, ${p.adrnr})`;
        const url = `${portal}/foto-einwilligung?k=${k}`;
        links.push(g.length > 1 || p.minderjaehrig ? `Für ${vorname(p.name)}: ${url}` : url);
      }
      const m = await mailtextFuellen(DB, v, 'mitglied.fotoeinwilligung', { Namen: aufzaehlung(g.map((p) => vorname(p.name))), Links: links.join('\n') });
      const r = await mailSenden(v, { modus: 'senden', anwendung: 'Mitglieder', objekt: `FOTO:${g[0].adrnr}`, an: g[0].email!, betreff: m.betreff, text: m.text, benutzer: von, anhaenge: [], persoenlich: false });
      if (r.status !== 'gesendet') f = r.fehler || r.hinweis || `Der Versand meldet „${r.status}“.`;
    } catch (e) { f = (e as Error).message || 'Versand fehlgeschlagen'; }
    if (f) fehler++; else gesendet++;
    for (const p of g) {
      await DB`insert into tco.bild_einwilligung_anfrage (adrnr, angefragt_am, fehler) values (${p.adrnr}, ${f ? null : new Date()}, ${f?.slice(0, 500) ?? null})
               on conflict (adrnr) do update set angefragt_am = coalesce(excluded.angefragt_am, tco.bild_einwilligung_anfrage.angefragt_am), fehler = excluded.fehler`;
    }
    const pause = versandPause();
    if (pause) await new Promise((ok) => setTimeout(ok, pause));
  }
  await DB`delete from tco.bild_einwilligung_link where gueltig_bis < now()`;
  return { gesendet, fehler };
}
