/**
 * Einarbeitungsplan (Issue #811): freundliche Erinnerung an offene Schritte nach den eingestellten Tagen (Standard 14 und
 * 42 Tage nach dem Start). Je Plan und Stufe höchstens eine Erinnerung (tco.ea_erinnerung); eine verpasste ältere Stufe
 * wird nicht nachgeholt. Empfänger: das Mitglied, bei Jugendlichen zusätzlich die Erwachsenen der Familie. Dazu Push an
 * deren Portalzugänge (abschaltbar je Benutzer).
 */
import { mailVerfuegbar } from '../../../../server/src/lib/mail.js';
import { pushAnBenutzer, pushStill } from '../../../../server/src/lib/push.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { heute } from '../format.js';
import { kontaktLesen, mailSenden } from '../kommunikation.js';
import { mailtextFuellen } from '../mailtexte.js';
import { familienAdrnrs } from '../mitglieder/familie.js';
import { PUSH } from '../push.js';
import { DB, vereinLesen, type Db } from '../verein.js';
import { autoAbhaken, cfgLesen, planeLesen } from './logik.js';
import { erinnerungFaellig, istJugend } from './regeln.js';

export const MAILTEXT_ERINNERUNG = 'einarbeitung.erinnerung';

interface Log { info: (o: unknown, t?: string) => void; warn: (o: unknown, t?: string) => void }

/** Empfänger einer Erinnerung: Adressnummern (Mitglied, bei Jugendlichen + erwachsene Familie) */
export async function empfaenger(db: Db, adrnr: string, jugend: boolean, jugendBis: number, stichtag = heute()): Promise<string[]> {
  if (!jugend) return [adrnr];
  const fam = (await familienAdrnrs(db, adrnr)).filter((a) => a !== adrnr);
  const erw = fam.length ? await db`select adrnr, geburtsdatum::text as g from tco.mitglieder where adrnr = any(${fam})` : [];
  return [adrnr, ...erw.filter((m) => !istJugend((m.g as string) ?? null, stichtag, jugendBis)).map((m) => m.adrnr as string)];
}

export async function erinnerungLauf(von: string, log: Log, stichtag = heute()): Promise<{ gesendet: number; abgehakt: number; hinweise: string[] }> {
  const c = await cfgLesen(DB);
  const hinweise: string[] = [];
  if (!c.checkliste_id) return { gesendet: 0, abgehakt: 0, hinweise: ['Keine Vorlage für den Einarbeitungsplan eingestellt.'] };
  const abgehakt = await autoAbhaken(DB);
  if (!c.erinnerung_tage.length) return { gesendet: 0, abgehakt, hinweise };
  const plaene = (await planeLesen(DB, { stichtag })).filter((p) => !p.ausgetreten && p.fortschritt.erledigt < p.fortschritt.gesamt);
  if (!plaene.length) return { gesendet: 0, abgehakt, hinweise };
  const gesendetBisher = new Map<number, number[]>();
  for (const r of await DB`select bezug_id, stufe from tco.ea_erinnerung where bezug_id = any(${plaene.map((p) => p.id)})`) {
    gesendetBisher.set(Number(r.bezug_id), [...(gesendetBisher.get(Number(r.bezug_id)) ?? []), Number(r.stufe)]);
  }
  const mail = await mailVerfuegbar();
  const portal = (await portalUrl()) ?? '';
  const v = await vereinLesen();
  let gesendet = 0;
  for (const p of plaene) {
    const stufe = erinnerungFaellig(p.start, stichtag, c.erinnerung_tage, gesendetBisher.get(p.id) ?? []);
    if (!stufe) continue;
    const [d] = await planeLesen(DB, { ids: [p.id], details: true, stichtag });
    const offen = (d.schritte ?? []).filter((s) => s.stand !== 'ERLEDIGT');
    const adrnrs = await empfaenger(DB, p.adrnr, p.jugend, c.jugend_bis, stichtag);
    const an: string[] = [];
    if (mail) {
      const emails = new Map<string, string>();
      for (const a of adrnrs) {
        const k = await kontaktLesen(DB, a);
        if (k?.email && !emails.has(k.email.toLowerCase())) emails.set(k.email.toLowerCase(), k.email);
      }
      const liste = offen.map((s) => `• ${s.titel}${s.ansprechpartner[0] ? ` – Ansprechpartner: ${s.ansprechpartner[0].name} (${s.ansprechpartner[0].rolle})` : ''}`).join('\n');
      for (const email of emails.values()) {
        try {
          const t = await mailtextFuellen(DB, v, MAILTEXT_ERINNERUNG, {
            Name: p.name, Vorname: p.name.split(' ')[0], Erledigt: String(p.fortschritt.erledigt), Gesamt: String(p.fortschritt.gesamt),
            Offen: liste, Link: portal ? `${portal}/tco/mein-einarbeitungsplan` : '',
          });
          const r = await mailSenden(v, { modus: 'senden', anwendung: 'Einarbeitung', objekt: `EA_PLAN:${p.id}`, an: email, betreff: t.betreff, text: t.text, benutzer: von, anhaenge: [], persoenlich: false });
          if (r.status === 'gesendet') an.push(email);
          else hinweise.push(`${p.name} (${email}): ${r.fehler || r.hinweis || r.status}`);
        } catch (e) {
          hinweise.push(`${p.name} (${email}): ${(e as Error).message}`);
          log.warn({ plan: p.id, err: (e as Error).message }, 'Einarbeitung: Erinnerung nicht gesendet');
        }
      }
    }
    const benutzer = (await DB`select benutzer_id::text as id from tco.mitglied_benutzer where adrnr = any(${adrnrs})`).map((r) => r.id as string);
    pushStill(() => pushAnBenutzer(benutzer, PUSH.einarbeitung, {
      titel: 'Einarbeitungsplan', text: `${p.name}: ${offen.length} Schritt${offen.length === 1 ? '' : 'e'} noch offen – schau mal rein.`, pfad: '/tco/mein-einarbeitungsplan',
    }));
    if (!an.length && !benutzer.length) hinweise.push(`${p.name}: weder E-Mail-Adresse noch Portalzugang – keine Erinnerung möglich.`);
    await DB`insert into tco.ea_erinnerung (bezug_id, stufe, an) values (${p.id}, ${stufe}, ${an.join(', ') || null}) on conflict do nothing`;
    if (an.length || benutzer.length) gesendet++;
  }
  return { gesendet, abgehakt, hinweise };
}
