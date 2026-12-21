import { mailVerfuegbar } from '../../../../server/src/lib/mail.js';
import { pushAnBenutzer, pushStill } from '../../../../server/src/lib/push.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { addTage, dat, wochentag, WOCHENTAG_TEXT } from '../format.js';
import { mailSenden } from '../kommunikation.js';
import { mailtextFuellen } from '../mailtexte.js';
import { PUSH } from '../push.js';
import { DB, vereinLesen, type Db } from '../verein.js';
import { cfgLesen, sitzungLesen, vorstandLesen, type SitzungDetail } from './logik.js';
import { sitzungNr } from './regeln.js';
import { signaturenLesen } from './signatur.js';

/**
 * Erinnerung vor der Vorstandssitzung (Job tco.vorstand.sitzung): Zwei Tage vor jeder geplanten Vorstandssitzung bekommt jedes
 * Vorstandsmitglied Push und E-Mail mit
 *  - den Protokollen früherer Sitzungen, die noch im Entwurf sind und die es selbst noch nicht (zur aktuellen Fassung) signiert hat,
 *  - der Bitte, seine Themen für die kommende Sitzung im Themenparkplatz einzutragen, und der bisherigen Tagesordnung,
 *  - den Links zur Sitzung, zum Signieren und zum neuen Thema.
 * Je Person und Sitzungstermin höchstens einmal (tco.vs_sitzung_erinnerung); wird die Sitzung verschoben, erinnert der Job zum neuen Termin.
 */
type Warner = { warn: (o: Record<string, unknown>, t?: string) => void };

/** so viele Tage vor der Sitzung wird erinnert; ein ausgefallener Lauf wird bis zum Vortag nachgeholt */
export const ERINNERUNG_TAGE = 2;

const basis = (portal: string) => portal.replace(/\/+$/, '');
export const sitzungPfad = (id: number) => `/tco/vorstand/${id}`;
export const signierenPfad = (id: number) => `/tco/protokoll-signieren?s=${id}`;
export const THEMA_NEU_PFAD = '/tco/vorstand?tab=themen&thema=neu';

/** „Donnerstag, 23.12.2026, 19:00 Uhr“ */
export function terminText(datum: string, beginn: string | null): string {
  const tag = WOCHENTAG_TEXT[wochentag(datum)];
  return `${tag ? `${tag}, ` : ''}${dat(datum)}${beginn ? `, ${beginn} Uhr` : ''}`;
}

/** Ort und ggf. Online-Link in einer Zeile */
export const ortText = (ort: string | null, online: string | null) => [ort?.trim(), online?.trim() ? `online: ${online.trim()}` : ''].filter(Boolean).join(' · ') || 'noch offen';

/** bisherige Tagesordnung als Liste; ohne Punkte ein Satz */
export function tagesordnungText(tops: { nr: number; titel: string }[]): string {
  return tops.length ? tops.map((t) => `${t.nr}. ${t.titel}`).join('\n') : 'Es stehen noch keine Punkte auf der Tagesordnung.';
}

export interface OffenesProtokoll { id: number; nr: string; datum: string }

/** Block zu den Protokollen, die die Person noch signieren muss – leer, wenn nichts offen ist (dann fällt der Absatz weg) */
export function protokolleText(offen: OffenesProtokoll[], portal: string): string {
  if (!offen.length) return '';
  const zeilen = offen.map((p) => `- ${p.nr} vom ${dat(p.datum)}: ${basis(portal)}${signierenPfad(p.id)}`);
  return `Bitte unterschreibe vorher ${offen.length === 1 ? 'das Protokoll' : 'die Protokolle'} (Zustimmung, Enthaltung oder Ablehnung, gern mit Kommentar):\n${zeilen.join('\n')}`;
}

/** Push: wer noch signieren muss, landet beim (ersten) Protokoll, sonst in der Sitzung */
export function pushInhalt(s: { id: number; nr: string; datum: string }, offen: OffenesProtokoll[]): { titel: string; text: string; pfad: string } {
  const titel = `Vorstandssitzung ${s.nr} am ${dat(s.datum)}`;
  if (offen.length) {
    return { titel, text: `Bitte ${offen.length === 1 ? `das Protokoll ${offen[0].nr}` : `${offen.length} Protokolle`} unterschreiben und deine Themen eintragen.`, pfad: signierenPfad(offen[0].id) };
  }
  return { titel, text: 'Bitte trage deine Themen für die Sitzung ein.', pfad: sitzungPfad(s.id) };
}

/** geplante Vorstandssitzungen (ohne GV, ohne abgesagten Termin) in 1 bis ERINNERUNG_TAGE Tagen */
export async function faelligeSitzungen(db: Db, heute: string): Promise<number[]> {
  return (await db`
    select s.id from tco.vs_sitzungen s left join tco.kal_events e on e.id = s.event_id
     where s.reihe = 'VS' and s.status = 'GEPLANT' and not coalesce(e.abgesagt, false)
       and coalesce((e.beginn at time zone 'Europe/Berlin')::date, s.datum) between ${addTage(heute, 1)}::date and ${addTage(heute, ERINNERUNG_TAGE)}::date
     order by coalesce((e.beginn at time zone 'Europe/Berlin')::date, s.datum), s.id`).map((r) => Number(r.id));
}

/** Empfänger: Mitglieder der Vorstandsgruppe und die Vorstands-Teilnehmer der Sitzung (je Person einmal) */
async function empfaenger(db: Db, s: SitzungDetail): Promise<{ adrnr: string; name: string }[]> {
  const alle = new Map<string, string>();
  for (const m of await vorstandLesen(db, (await cfgLesen(db)).gruppe_id)) alle.set(m.adrnr, [m.vorname, m.nachname].filter(Boolean).join(' ') || m.name);
  for (const t of s.teilnehmer) if (t.art === 'VORSTAND' && t.adrnr && !alle.has(t.adrnr)) alle.set(t.adrnr, t.name);
  return [...alle].map(([adrnr, name]) => ({ adrnr, name }));
}

/** Protokolle früherer Sitzungen im Entwurf: je Person die, bei denen sie berechtigt ist und zur aktuellen Fassung noch nicht signiert hat */
async function offeneProtokolle(db: Db, vor: string): Promise<{ liste: Map<string, OffenesProtokoll[]> }> {
  const rows = await db`
    select s.id from tco.vs_sitzungen s left join tco.kal_events e on e.id = s.event_id
     where s.status = 'ENTWURF' and coalesce((e.beginn at time zone 'Europe/Berlin')::date, s.datum) < ${vor}::date
     order by coalesce((e.beginn at time zone 'Europe/Berlin')::date, s.datum), s.id`;
  const liste = new Map<string, OffenesProtokoll[]>();
  for (const r of rows) {
    const s = await sitzungLesen(db, Number(r.id));
    const sig = await signaturenLesen(db, s.id, { s });
    for (const m of sig.mitglieder) {
      if (m.signatur?.aktuell) continue;
      if (!s.teilnehmer.some((t) => t.art === 'VORSTAND' && t.adrnr === m.adrnr)) continue;
      liste.set(m.adrnr, [...(liste.get(m.adrnr) ?? []), { id: s.id, nr: s.nr, datum: s.datum }]);
    }
  }
  return { liste };
}

/** die Sitzung direkt davor (Reihe VS), wenn ihr Protokoll noch nicht im Entwurf ist – Hinweis für das Laufprotokoll */
async function protokollFehlt(db: Db, s: SitzungDetail): Promise<string | null> {
  const [v] = await db`
    select s.id, s.jahr, s.lfd, s.reihe, s.status from tco.vs_sitzungen s left join tco.kal_events e on e.id = s.event_id
     where s.reihe = 'VS' and s.id <> ${s.id} and coalesce((e.beginn at time zone 'Europe/Berlin')::date, s.datum) < ${s.datum}::date
     order by coalesce((e.beginn at time zone 'Europe/Berlin')::date, s.datum) desc, s.id desc limit 1`;
  if (!v || (v.status !== 'GEPLANT' && v.status !== 'LAEUFT')) return null;
  return `Das Protokoll der Sitzung ${sitzungNr(Number(v.jahr), Number(v.lfd), v.reihe as string)} ist noch nicht im Entwurf – signieren lässt es sich erst danach.`;
}

export interface ErinnerungErgebnis { sitzungen: number; personen: number; mails: number; pushs: number; hinweise: string[] }

/** Erinnerung zu einer Sitzung an alle, die zu diesem Termin noch keine bekommen haben (mit `nochmal` an alle) */
export async function sitzungErinnern(db: Db, sitzungId: number, von: string, log: Warner, o: { nochmal?: boolean } = {}): Promise<ErinnerungErgebnis> {
  const s = await sitzungLesen(db, sitzungId);
  const erg: ErinnerungErgebnis = { sitzungen: 1, personen: 0, mails: 0, pushs: 0, hinweise: [] };
  const schon = o.nochmal ? new Set<string>() : new Set((await db`select adrnr from tco.vs_sitzung_erinnerung where sitzung_id = ${s.id} and datum = ${s.datum}::date`).map((r) => r.adrnr as string));
  const personen = (await empfaenger(db, s)).filter((p) => !schon.has(p.adrnr));
  if (!personen.length) return { ...erg, sitzungen: 0 };
  const fehlt = await protokollFehlt(db, s);
  if (fehlt) erg.hinweise.push(fehlt);
  const { liste } = await offeneProtokolle(db, s.datum);
  const portal = (await portalUrl()) ?? '';
  const mail = await mailVerfuegbar();
  if (!mail) erg.hinweise.push('Der E-Mail-Versand ist nicht eingerichtet – erinnert wurde nur per Push.');
  else if (!portal) erg.hinweise.push('Die Adresse des Portals ist nicht eingestellt – ohne sie gibt es keine Links in der E-Mail, erinnert wurde nur per Push.');
  const v = await vereinLesen();
  const daten = new Map((await db`select adrnr, vorname, email from tco.mitglieder where adrnr = any(${personen.map((p) => p.adrnr)})`).map((m) => [m.adrnr as string, m]));
  const benutzer = await db`select benutzer_id, adrnr from tco.mitglied_benutzer where adrnr = any(${personen.map((p) => p.adrnr)})`;
  const tagesordnung = tagesordnungText(s.tops.map((t) => ({ nr: t.nr, titel: t.titel })));

  for (const p of personen) {
    const offen = liste.get(p.adrnr) ?? [];
    erg.personen++;
    // Push an die eigenen Benutzer des Mitglieds (ohne Familie)
    const ids = benutzer.filter((b) => b.adrnr === p.adrnr).map((b) => b.benutzer_id as string);
    if (ids.length) {
      const inhalt = pushInhalt(s, offen);
      pushStill(() => pushAnBenutzer(ids, PUSH.sitzung, inhalt));
      erg.pushs++;
    }
    let gesendet: string | null = null;
    const m = daten.get(p.adrnr);
    const an = (m?.email as string | null | undefined)?.trim();
    if (mail && portal) {
      if (!an) erg.hinweise.push(`${p.name}: keine E-Mail-Adresse${ids.length ? ' – nur per Push erinnert' : ' und kein Portalzugang – nicht erinnert'}.`);
      else {
        const werte: Record<string, string> = {
          Vorname: (m?.vorname as string) || 'zusammen', Nummer: s.nr, Titel: s.titel, Termin: terminText(s.datum, s.beginn), Ort: ortText(s.ort, s.online_link),
          Link: `${basis(portal)}${sitzungPfad(s.id)}`, ThemaLink: `${basis(portal)}${THEMA_NEU_PFAD}`, Tagesordnung: tagesordnung, Protokolle: protokolleText(offen, portal),
        };
        try {
          const t = await mailtextFuellen(db, v, 'vorstand.sitzung.erinnerung', werte);
          const r = await mailSenden(v, { modus: 'senden', anwendung: 'Vorstandssitzungen', objekt: `VS_SITZUNG:${s.id}`, an, betreff: t.betreff, text: t.text, benutzer: von, anhaenge: [], persoenlich: false });
          if (r.status === 'fehler') erg.hinweise.push(`${p.name} (${an}): ${r.fehler}`);
          else { gesendet = an; erg.mails++; }
        } catch (e) {
          log.warn({ sitzung: s.id, err: (e as Error).message }, 'Erinnerung vor der Sitzung: E-Mail nicht gesendet');
          erg.hinweise.push(`${p.name} (${an}): ${(e as Error).message}`);
        }
      }
    }
    await db`insert into tco.vs_sitzung_erinnerung (sitzung_id, adrnr, datum, push, email, protokolle)
             values (${s.id}, ${p.adrnr}, ${s.datum}::date, ${ids.length > 0}, ${gesendet}, ${offen.length})
             on conflict (sitzung_id, adrnr, datum) do update set am = now(), push = excluded.push, email = excluded.email, protokolle = excluded.protokolle`;
  }
  return erg;
}

/** Job tco.vorstand.sitzung: alle fälligen Sitzungen */
export async function sitzungErinnerungLauf(von: string, log: Warner, heute: string): Promise<ErinnerungErgebnis> {
  const ges: ErinnerungErgebnis = { sitzungen: 0, personen: 0, mails: 0, pushs: 0, hinweise: [] };
  for (const id of await faelligeSitzungen(DB, heute)) {
    const r = await sitzungErinnern(DB, id, von, log);
    ges.sitzungen += r.sitzungen; ges.personen += r.personen; ges.mails += r.mails; ges.pushs += r.pushs; ges.hinweise.push(...r.hinweise);
  }
  return ges;
}
