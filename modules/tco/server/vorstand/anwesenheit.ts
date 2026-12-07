import { randomBytes, timingSafeEqual } from 'node:crypto';
import QRCode from 'qrcode';
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { condense } from '../format.js';

/**
 * Anwesenheit der Mitglieder bei Sitzungen und Generalversammlungen – per QR-Code mit dem eigenen Handy.
 *
 * Ablauf: Die Sitzungsleitung öffnet die Erfassung (tco.vs_qr.offen) und zeigt den QR-Code. Er enthält die Adresse
 * <Portal>/tco/anwesenheit?s=<Sitzung>&c=<Code>. Das Mitglied scannt, meldet sich im Portal an (die Anmeldeseite führt danach
 * zurück) und bestätigt – eingetragen wird immer die Person der Anmeldung, nie eine Angabe aus der Anfrage.
 *
 * Schutz: Der Code allein trägt niemanden ein – es braucht die eigene Anmeldung, und die Erfassung muss offen sein. Ein
 * abfotografierter Code nützt nach dem Schließen nichts mehr; „Neuer Code“ macht einen weitergegebenen sofort ungültig.
 * Jeder Eintrag trägt Zeitpunkt und Weg (QR oder von Hand).
 */

export type Weg = 'QR' | 'HAND';
export interface Anwesender { adrnr: string; name: string; weg: Weg; erfasst_am: string; erfasst_von: string | null }

/** zufälliger Code für den QR-Code (URL-sicher, 16 Zeichen) */
export const neuerCode = () => randomBytes(12).toString('base64url');

/** Adresse im QR-Code */
export const checkinLink = (url: string, sitzungId: number, code: string) => `${url.replace(/\/+$/, '')}/tco/anwesenheit?s=${sitzungId}&c=${encodeURIComponent(code)}`;

/** Codes vergleichen, ohne über die Laufzeit etwas zu verraten */
export function codeGleich(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const personName = (m: { vorname?: string | null; nachname?: string | null }) => condense(`${m.vorname ?? ''} ${m.nachname ?? ''}`);

export async function anwesendeLesen(db: Db, sitzungId: number): Promise<Anwesender[]> {
  return (await db`select a.adrnr, a.weg, a.erfasst_am, a.erfasst_von, m.vorname, m.nachname
                     from tco.vs_anwesenheit a left join tco.mitglieder m on m.adrnr = a.adrnr
                    where a.sitzung_id = ${sitzungId} order by lower(m.nachname), lower(m.vorname), a.adrnr`)
    .map((r) => ({ adrnr: r.adrnr as string, name: personName(r) || (r.adrnr as string), weg: r.weg as Weg,
      erfasst_am: new Date(r.erfasst_am as string).toISOString(), erfasst_von: (r.erfasst_von as string | null) ?? null }));
}

/** Stand der Erfassung; Link und QR-Code nur mit `mitCode` (Pflegerecht) und nur, solange die Erfassung offen ist */
export async function anwesenheitLesen(db: Db, sitzungId: number, o: { mitCode: boolean; portal: string | null }) {
  const [q] = await db`select code, offen from tco.vs_qr where sitzung_id = ${sitzungId}`;
  const liste = await anwesendeLesen(db, sitzungId);
  const offen = !!q?.offen;
  const link = o.mitCode && offen && o.portal ? checkinLink(o.portal, sitzungId, q.code as string) : null;
  return {
    offen, liste, anzahl: liste.length, link,
    qr: link ? await QRCode.toDataURL(link, { errorCorrectionLevel: 'M', margin: 2, width: 720 }) : null,
    /** die Adresse des Portals fehlt in den Einstellungen – ohne sie gibt es keinen QR-Code */
    portal_fehlt: o.mitCode && !o.portal,
  };
}

/** Erfassung öffnen oder schließen; `neu` vergibt einen neuen Code (ein weitergegebener wird ungültig) */
export async function erfassungSetzen(tx: Db, sitzungId: number, offen: boolean, neu: boolean, wer: string): Promise<string> {
  const [s] = await tx`select id from tco.vs_sitzungen where id = ${sitzungId} for update`;
  if (!s) throw new BusinessError('Die Sitzung gibt es nicht (mehr).', 404);
  const [q] = await tx`select code from tco.vs_qr where sitzung_id = ${sitzungId}`;
  const code = !q || neu ? neuerCode() : (q.code as string);
  await tx`insert into tco.vs_qr (sitzung_id, code, offen, geaendert_von) values (${sitzungId}, ${code}, ${offen}, ${wer})
           on conflict (sitzung_id) do update set code = excluded.code, offen = excluded.offen, geaendert_am = now(), geaendert_von = excluded.geaendert_von`;
  return offen ? (neu && q ? 'Neuer QR-Code vergeben – der bisherige gilt nicht mehr.' : 'Erfassung geöffnet – der QR-Code kann gezeigt werden.') : 'Erfassung geschlossen – der QR-Code trägt niemanden mehr ein.';
}

/** Sitzung zum Code – für die Seite, die das Mitglied nach dem Scannen sieht. Wirft, wenn der Code nicht (mehr) gilt. */
export async function sitzungZumCode(db: Db, sitzungId: number, code: string): Promise<{ id: number; titel: string; datum: string; ort: string | null }> {
  const [r] = await db`select s.id, s.titel, s.datum::text as datum, s.ort, q.code, q.offen
                         from tco.vs_sitzungen s left join tco.vs_qr q on q.sitzung_id = s.id where s.id = ${sitzungId}`;
  if (!r || !r.code || !codeGleich(String(r.code), code)) throw new BusinessError('Dieser QR-Code gilt nicht (mehr). Bitte den aktuellen Code scannen.', 404);
  if (!r.offen) throw new BusinessError('Die Erfassung der Anwesenheit ist geschlossen. Bitte bei der Sitzungsleitung melden.');
  return { id: Number(r.id), titel: r.titel as string, datum: r.datum as string, ort: (r.ort as string | null) ?? null };
}

/** Als anwesend eintragen. Wer als Vorstandsmitglied in der Teilnehmerliste steht, gilt dort ebenfalls als anwesend. */
async function eintragen(tx: Db, sitzungId: number, adrnr: string, weg: Weg, wer: string): Promise<boolean> {
  const [m] = await tx`select 1 from tco.mitglieder where adrnr = ${adrnr}`;
  if (!m) throw new BusinessError('Mitglied nicht gefunden.', 404);
  const r = await tx`insert into tco.vs_anwesenheit (sitzung_id, adrnr, weg, erfasst_von) values (${sitzungId}, ${adrnr}, ${weg}, ${wer}) on conflict do nothing returning adrnr`;
  await tx`update tco.vs_teilnehmer set status = 'ANWESEND' where sitzung_id = ${sitzungId} and adrnr = ${adrnr} and status in ('OFFEN', 'FEHLT')`;
  return r.length > 0;
}

/** Mitglied bestätigt nach dem Scannen seine Anwesenheit – `adrnr` kommt aus der Anmeldung */
export async function einchecken(tx: Db, sitzungId: number, code: string, adrnr: string, wer: string): Promise<{ neu: boolean; titel: string }> {
  const s = await sitzungZumCode(tx, sitzungId, code);
  return { neu: await eintragen(tx, sitzungId, adrnr, 'QR', wer), titel: s.titel };
}

/** Die Pflege trägt ein Mitglied von Hand ein oder nimmt einen Eintrag zurück */
export async function anwesenheitSetzen(tx: Db, sitzungId: number, adrnr: string, dabei: boolean, wer: string): Promise<string> {
  const [s] = await tx`select id from tco.vs_sitzungen where id = ${sitzungId}`;
  if (!s) throw new BusinessError('Die Sitzung gibt es nicht (mehr).', 404);
  if (!dabei) {
    await tx`delete from tco.vs_anwesenheit where sitzung_id = ${sitzungId} and adrnr = ${adrnr}`;
    return 'Eintrag entfernt.';
  }
  return (await eintragen(tx, sitzungId, adrnr, 'HAND', wer)) ? 'Als anwesend eingetragen.' : 'Die Person steht schon auf der Liste.';
}
