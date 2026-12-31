import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { sql, withChange, type Tx } from '../../../server/src/db.js';
import { sha256 } from '../../../server/src/auth.js';
import { Bremse } from '../../../server/src/bremse.js';
import { BusinessError } from '../../../server/src/errors.js';
import { funktionAktiv } from '../../../server/src/funktionsschalter.js';
import { portalUrl } from '../../../server/src/kennwort.js';
import { fahrtenLesen } from './erinnerung.js';
import { gueltig, type ErinnerungFahrt, type ErinnerungTermin, type TerminArt } from './erinnerung-logik.js';
import { absenderPasst, antwortLesen, CODE_ZEICHEN, codeImText, spaeter, type Deutung } from './erinnerung-antwort-logik.js';
import { fahrtKennung } from './fahrten.js';
import { heute } from './format.js';
import { adressListe } from './sammelversand-logik.js';

/**
 * Antwort des Frachtführers auf die Erinnerung: persönlicher Link je E-Mail (öffentliche Seite /rueckmeldung) und Auslesen der
 * Antwort-E-Mail im Posteingang. Beide gelten nur für die Termine dieser einen E-Mail und nie gegen einen Eintrag von Hand.
 * Doku: docs/transport/erinnerung-an-frachtfuehrer.md
 */
export const F_ANTWORT = 'transport.erinnerung.antwort';
const GUELTIG_TAGE = 3;

interface LinkTermin { nr: string; pos: number; art: TerminArt; datum: string; adrnr: number }
interface Link { empfaenger: string; sprache: 'D' | 'E'; mailtext: string; termine: LinkTermin[]; abgelaufen: boolean }

/** Link und Referenz für eine Erinnerung; ohne Portal-Adresse gibt es nur das Formular. Gültig erst mit `speichern` (fertiger Mailtext) */
export async function linkErzeugen(m: { an: string; sprache: 'D' | 'E'; termine: ErinnerungTermin[] }): Promise<{ link: string | null; code: string; speichern: (mailtext: string) => Promise<void> }> {
  const token = crypto.randomBytes(32).toString('base64url');
  const code = `EF-${Array.from({ length: 10 }, () => CODE_ZEICHEN[crypto.randomInt(CODE_ZEICHEN.length)]).join('')}`;
  const termine: LinkTermin[] = m.termine.map((t) => ({ nr: t.fahrt.auftragsnr, pos: t.fahrt.pos, art: t.art, datum: t.termin.datum!, adrnr: Number(t.fahrt.empfaenger!.adrnr) }));
  const url = await portalUrl();
  return {
    link: url ? `${url}/rueckmeldung?t=${token}` : null, code,
    speichern: async (mailtext) => {
      await sql`delete from transport.erinnerung_links where gueltig_bis < now() - interval '90 days'`;
      // der Link selbst steht nirgends in der Datenbank
      await sql`insert into transport.erinnerung_links (token_hash, code, empfaenger, sprache, mailtext, termine, gueltig_bis)
                values (${sha256(token)}, ${code}, ${m.an}, ${m.sprache}, ${mailtext.replaceAll(token, '')}, ${sql.json(termine as never)}, now() + make_interval(days => ${GUELTIG_TAGE}))`;
    },
  };
}

async function linkLesen(wo: { token: string } | { code: string }): Promise<Link | null> {
  const [l] = await sql`select empfaenger, sprache, mailtext, termine, gueltig_bis < now() as abgelaufen from transport.erinnerung_links
                         where ${'token' in wo ? sql`token_hash = ${sha256(wo.token)}` : sql`code = ${wo.code}`}`;
  return (l as unknown as Link | undefined) ?? null;
}

type Zustand = 'offen' | 'verschoben' | 'geschlossen';
/** Fahrt zum Termin des Links: nur, solange Auftrag offen, Termin unverändert und derselbe Frachtführer eingetragen ist */
function terminStand(fahrten: ErinnerungFahrt[], t: LinkTermin): { fahrt: ErinnerungFahrt | null; zustand: Zustand } {
  const fahrt = fahrten.find((f) => f.auftragsnr === t.nr && f.pos === t.pos) ?? null;
  if (!fahrt || !fahrt.offen || Number(fahrt.empfaenger?.adrnr) !== t.adrnr) return { fahrt: null, zustand: 'geschlossen' };
  return { fahrt, zustand: (t.art === 'L' ? fahrt.laden : fahrt.entladen).datum === t.datum ? 'offen' : 'verschoben' };
}

const VON = { link: 'Frachtführer (Link)', mail: 'Frachtführer (E-Mail)' } as const;
const klartext = (d: Deutung) => (d.status === 'unklar' ? d.text : d.status === 'ok' ? 'in Ordnung' : d.notiz ?? 'Problem');

/** Meldungen speichern; zurück kommt, was abgehakt wurde und was ein Mensch ansehen muss */
async function melden(link: Link, meldungen: Map<number, Deutung>, quelle: 'link' | 'mail', zeit = new Date()): Promise<{ gesetzt: number; pruefen: number; verfallen: number }> {
  const erg = { gesetzt: 0, pruefen: 0, verfallen: 0 };
  const nrs = [...new Set(link.termine.map((t) => t.nr))].sort();
  await withChange({ userId: null, username: VON[quelle], action: 'RUECKMELDUNG_FRACHTFUEHRER' }, async (tx: Tx) => {
    await tx`select 1 from transport.auftraege where auftragsnr = any(${nrs}) order by auftragsnr for update`;
    const fahrten = await fahrtenLesen(nrs, tx);
    for (const [i, d] of meldungen) {
      const t = link.termine[i];
      const { fahrt, zustand } = terminStand(fahrten, t);
      if (!fahrt || zustand !== 'offen') { erg.verfallen++; continue; }
      const da = gueltig(fahrt, t.art);
      const vonHand = !!da && da.quelle === 'hand' && da.status !== 'offen';
      if (vonHand && d.status === da.status && d.status === 'ok') { erg.gesetzt++; continue; }
      // die Antwort-E-Mail kommt erst mit dem nächsten Abruf: Neueres geht vor
      if (da?.gemeldetAm && !vonHand && new Date(da.gemeldetAm) > zeit) { erg.gesetzt++; continue; }
      const w = vonHand || d.status === 'unklar'
        ? { antwort: klartext(d) }
        : { status: d.status, notiz: d.notiz, gemeldet_am: zeit, gemeldet_von: VON[quelle], quelle, antwort: null };
      // eine Zeile zu einem früheren Termin gilt nicht mehr und wird ersetzt
      if (!da) await tx`delete from transport.rueckmeldungen where auftragsnr = ${t.nr} and pos = ${t.pos} and art = ${t.art}`;
      await tx`insert into transport.rueckmeldungen ${tx({ auftragsnr: t.nr, pos: t.pos, art: t.art, datum: t.datum, ...w } as Record<string, unknown>)}
               on conflict (auftragsnr, pos, art) do update set ${tx(w as Record<string, unknown>)}`;
      if (vonHand || d.status === 'unklar') erg.pruefen++; else erg.gesetzt++;
    }
  });
  return erg;
}

/**
 * Antwort auf eine Erinnerung im Posteingang erkennen (Referenz „EF-…“). null = keine. Von fremden Absendern wird nichts abgehakt.
 * `erledigt`: alles eindeutig übernommen – die E-Mail braucht dann niemand mehr in der Prüfliste.
 */
export async function antwortAusMail(m: { von: string; betreff: string; text: string; zeit: Date }): Promise<{ erledigt: boolean; hinweis: string } | null> {
  if (!funktionAktiv(F_ANTWORT) || !funktionAktiv('transport.erinnerung')) return null;
  const code = codeImText(m.betreff, m.text);
  const link = code ? await linkLesen({ code }) : null;
  if (!link) return null;
  const passt = absenderPasst(m.von, adressListe(link.empfaenger));
  const anzahl = new Map<string, number>((await sql`
    select auftragsnr, count(*)::int + 1 as n from transport.fahrten where auftragsnr = any(${link.termine.map((t) => t.nr)}) group by auftragsnr`).map((r) => [r.auftragsnr as string, r.n as number]));
  const gelesen = antwortLesen(m.text, link.termine.map((t) => ({ kennung: fahrtKennung(t.nr, t.pos, anzahl.get(t.nr) ?? 1), art: t.art })), link.mailtext);
  if (!gelesen.size) return { erledigt: false, hinweis: 'Antwort auf eine Erinnerung – keine Rückmeldung erkannt.' };
  const meldungen = passt ? gelesen : new Map([...gelesen].map(([i, d]) => [i, { status: 'unklar', text: `${klartext(d)} (von ${m.von})`.slice(0, 300) } as Deutung]));
  const r = await melden(link, meldungen, 'mail', m.zeit);
  return {
    erledigt: !r.pruefen && !r.verfallen && r.gesetzt > 0,
    hinweis: ['Antwort auf eine Erinnerung:', r.gesetzt ? `${r.gesetzt} Rückmeldung(en) übernommen.` : '', r.pruefen ? `${r.pruefen} bitte am Auftrag prüfen.` : '',
      r.verfallen ? `${r.verfallen} Termin(e) inzwischen verschoben oder abgeschlossen.` : ''].filter(Boolean).join(' '),
  };
}

// ---------------------------------------------------------------- öffentliche Seite /rueckmeldung (ohne Anmeldung)
const bremse = new Bremse({ text: 'Zu viele Aufrufe von dieser Verbindung. Bitte später erneut versuchen. / Too many requests, please try again later.' });
const tokenSchema = z.string().max(200).default('');

async function gueltigerLink(token: string): Promise<Link> {
  const l = /^[A-Za-z0-9_-]{43}$/.test(token) ? await linkLesen({ token }) : null;
  if (!l) throw new BusinessError('Der Link ist ungültig. / This link is invalid.', 404);
  if (l.abgelaufen) throw new BusinessError('Der Link ist abgelaufen. Bitte rufen Sie uns an oder antworten Sie auf die E-Mail. / This link has expired. Please call us or reply to the e-mail.', 410);
  return l;
}

/** nur, was der Frachtführer aus seiner E-Mail schon kennt – kein Kunde, keine Preise, keine internen Notizen */
async function seite(l: Link) {
  const [firma] = await sql`select name, telefon from transport.firma where id = 1`;
  const fahrten = await fahrtenLesen([...new Set(l.termine.map((t) => t.nr))]);
  return {
    sprache: l.sprache, firma: (firma?.name as string | null) ?? '', telefon: (firma?.telefon as string | null) ?? '', heute: heute(),
    termine: l.termine.map((t, nr) => {
      const { fahrt, zustand } = terminStand(fahrten, t);
      if (!fahrt) return { nr, kennung: t.nr, art: t.art, datum: t.datum, zeit: null, ort: null, kennzeichen: null, zustand, status: null, notiz: null, am: null };
      const o = t.art === 'L' ? fahrt.laden : fahrt.entladen;
      const z = zustand === 'offen' ? gueltig(fahrt, t.art) : null;
      const eigen = z && z.quelle !== 'hand' && z.status !== 'offen';
      const kz = fahrt.kennzeichen?.trim();
      return {
        nr, kennung: fahrt.kennung, art: t.art, datum: t.datum, zeit: o.zeit, ort: o.ort, kennzeichen: kz && kz !== 'Bitte angeben' ? kz : null, zustand,
        // Einträge der Disposition zeigt die Seite nur, wenn alles in Ordnung ist
        status: eigen || z?.status === 'ok' ? z!.status : null, notiz: eigen ? z!.notiz : null, am: eigen ? z!.gemeldetAm : null,
      };
    }),
  };
}

export async function erinnerungAntwortRoutes(app: FastifyInstance) {
  app.get('/rueckmeldung', async (req) => {
    bremse.pruefen(req, 120, 'lesen');
    return seite(await gueltigerLink(z.object({ t: tokenSchema }).parse(req.query).t));
  });

  app.post('/rueckmeldung', async (req) => {
    bremse.pruefen(req, 60, 'melden');
    const b = z.object({
      t: tokenSchema, nr: z.number().int().min(0).max(200), status: z.enum(['ok', 'spaeter', 'problem']),
      uhrzeit: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Uhrzeit bitte als HH:MM angeben. / Please enter the time as HH:MM.').optional(), notiz: z.string().trim().max(250).default(''),
    }).parse(req.body);
    const l = await gueltigerLink(b.t);
    if (!l.termine[b.nr]) throw new BusinessError('Den Termin gibt es nicht. / Unknown appointment.', 404);
    if (b.status === 'spaeter' && !b.uhrzeit) throw new BusinessError('Bitte die voraussichtliche Uhrzeit angeben. / Please enter the expected time.');
    if (b.status === 'problem' && !b.notiz) throw new BusinessError('Bitte kurz schreiben, was los ist. / Please describe the problem.');
    const d: Deutung = b.status === 'ok' ? { status: 'ok', notiz: b.notiz || null } : b.status === 'spaeter' ? spaeter(b.uhrzeit!, b.notiz) : { status: 'problem', notiz: b.notiz };
    const r = await melden(l, new Map([[b.nr, d]]), 'link');
    if (r.verfallen) throw new BusinessError('Der Termin wurde inzwischen geändert. Bitte rufen Sie uns an. / This appointment has changed. Please call us.', 409);
    return seite(l);
  });
}
