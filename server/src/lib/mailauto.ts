/**
 * Automatische Wiederholung von E-Mails nach vorübergehendem Fehler (Job „core.mail.wiederholen“, Administration → System → Jobs).
 *
 * Kandidaten: ursprüngliche Einträge (keine Wiederholungen) der letzten 24 Stunden mit Status „fehler“, deren Fehler vorübergehend ist
 * (lib/mailzustellung.ts → voruebergehenderFehler), mit gespeichertem Inhalt bzw. Wiederholungsanleitung und noch nicht erfolgreich
 * wiederholt. Versucht wird nach den Abständen AUTO_ABSTAENDE_MIN (vom ersten Versand bzw. vom letzten Versuch an).
 * Jeder Versuch steht als eigener Eintrag mit Verweis auf den ursprünglichen im Protokoll (Zeitverlauf der Detailansicht).
 * Gibt der Job auf, steht die E-Mail als Störung im Arbeitsvorrat – vorher nicht (mailSenden meldet vorübergehende Fehler still).
 */
import { sql, withChange } from '../db.js';
import { MAIL_HOOKS } from '../mail-hooks.js';
import { stoerungMelden } from './hinweise.js';
import { alsWiederholung, autoWiederholbar, mailWiederholen } from './mail.js';
import { AUTO_ABSTAENDE_MIN, voruebergehenderFehler } from './mailzustellung.js';

const MAX = AUTO_ABSTAENDE_MIN.length;

/** Ids der Einträge, deren nächster automatischer Versuch fällig ist (älteste zuerst) */
export async function faelligeWiederholungen(jetzt = new Date()): Promise<number[]> {
  const rows = await sql`
    select id, fehler, auto_versuche, nachricht->'wiederholung'->>'art' as w_art, coalesce(auto_letzter, zeit) as basis
      from core.mail_protokoll
     where status = 'fehler' and ursprung_id is null and nachricht is not null
       and coalesce(erneut_status, '') not in ('gesendet', 'entwurf')
       and zeit > ${new Date(jetzt.getTime() - 86_400_000)} and auto_versuche < ${MAX}
     order by id`;
  return rows.filter((r) => {
    const n = r.w_art ? { wiederholung: { art: r.w_art as string } } : { mail: true };
    if (!voruebergehenderFehler(r.fehler as string | null) || !autoWiederholbar(n)) return false;
    const abstand = AUTO_ABSTAENDE_MIN[Number(r.auto_versuche)] * 60_000;
    return new Date(r.basis as string).getTime() + abstand <= jetzt.getTime();
  }).map((r) => Number(r.id));
}

/** einen Eintrag automatisch erneut senden; meldet die Störung, wenn es der letzte Versuch war oder der Fehler nicht mehr vorübergehend ist */
export async function autoWiederholen(id: number, wer: string): Promise<{ ok: boolean; text: string }> {
  try {
    const r = await alsWiederholung(id, true, () => withChange(
      { userId: null, username: wer, action: 'MAIL_AUTO', reason: `E-Mail-Protokoll ${id}: automatische Wiederholung nach vorübergehendem Fehler` },
      (tx) => mailWiederholen(tx, id, wer, MAIL_HOOKS)));
    await sql`update core.mail_protokoll set auto_versuche = auto_versuche + 1, auto_letzter = now() where id = ${id}`;
    return { ok: true, text: [r.text, ...r.warnungen].join(' · ') };
  } catch (e) {
    const fehler = (e as Error).message;
    const [p] = await sql`update core.mail_protokoll set auto_versuche = auto_versuche + 1, auto_letzter = now()
                           where id = ${id} returning auto_versuche, an, betreff`;
    const versuche = Number(p?.auto_versuche ?? MAX);
    const aufgeben = versuche >= MAX || !voruebergehenderFehler(fehler);
    if (aufgeben) {
      if (versuche < MAX) await sql`update core.mail_protokoll set auto_versuche = ${MAX} where id = ${id}`;
      await stoerungMelden({
        modul: 'core', quelle: 'MAIL_FEHLER', bereich: 'Administration', recht: 'core.mail:display', art: 'E-Mail nicht gesendet', icon: 'email',
        titel: `an ${p?.an || '(ohne Empfänger)'}`.slice(0, 200), pfad: '/admin/mailprotokoll',
        text: `${p?.betreff ?? ''} – ${fehler} (${versuche} automatische(r) Versuch(e), aufgegeben)`.replace(/\s+/g, ' ').slice(0, 300),
      });
    }
    return { ok: false, text: `${fehler}${aufgeben ? ' – aufgegeben, steht im Arbeitsvorrat' : ` – nächster Versuch in ${AUTO_ABSTAENDE_MIN[versuche]} Minuten`}` };
  }
}
