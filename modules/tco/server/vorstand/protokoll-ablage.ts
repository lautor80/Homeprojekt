import { BusinessError } from '../../../../server/src/errors.js';
import { kontextAblegen, kontextAktualisieren } from '../../../../server/src/lib/paperless-mapping.js';
import { heute } from '../format.js';
import { K } from '../paperless-kontexte.js';
import { DB, paperless, plAktiv, vereinLesen, type Db } from '../verein.js';
import { protokollPdf } from './pdf.js';
import { ART_TEXT, type Art } from './regeln.js';
import { signaturStandText } from './signatur-regeln.js';
import { signaturenLesen } from './signatur.js';

/**
 * Ablage des freigegebenen Protokolls in Paperless (Kontext „Protokoll einer Vorstandssitzung“ der zentralen Zuordnung,
 * Administration → Schnittstellen → Paperless). Standard: Titel = Sitzungsnummer (VS 2026/06), Korrespondent = wer freigibt,
 * Datum = Tag der Sitzung, Dokumenttyp „Protokoll Vorstandsitzung“, Feld SAP = true, Speicherpfad „Vorstandsprotokolle“, ohne Tags.
 *
 * Die Ablage läuft nach der Freigabe außerhalb ihrer Transaktion: Ist Paperless nicht erreichbar, bleibt das Protokoll freigegeben,
 * der Fehler steht an der Sitzung (paperless_fehler) und „Erneut ablegen“ holt es nach. Wurde das Protokoll schon einmal abgelegt
 * (Freigabe zurückgenommen und erneut erteilt), wird das PDF eine neue Version desselben Dokuments.
 *
 * Issue 666: Das abgelegte Protokoll steht als Verknüpfung in den Anlagen der Sitzung (tco.vs_anlagen, art = 'PROTOKOLL',
 * je Sitzung genau eine). Eine neue Version ändert die Verknüpfung nicht – Öffnen zeigt die jüngste Version, die älteren
 * sind über die Versionen erreichbar. Entsteht ein neues Dokument (z. B. das alte wurde in Paperless gelöscht), zeigt die
 * Verknüpfung danach auf dieses.
 */

/** Dateiname der Protokoll-Verknüpfung, z. B. „Protokoll VS 2026/06.pdf“ */
export const protokollDateiname = (nr: string) => `Protokoll ${nr}.pdf`;

/** Verknüpfung „Protokoll“ in den Anlagen der Sitzung anlegen bzw. auf das Paperless-Dokument nachführen */
export async function protokollVerknuepfen(db: Db, sitzungId: number, paperlessId: number, nr: string, groesse: number, wer: string): Promise<void> {
  await db`insert into tco.vs_anlagen (sitzung_id, top_id, dateiname, mime, groesse, paperless_id, art, erstellt_von)
           values (${sitzungId}, null, ${protokollDateiname(nr)}, 'application/pdf', ${groesse}, ${paperlessId}, 'PROTOKOLL', ${wer})
           on conflict (sitzung_id) where art = 'PROTOKOLL'
           do update set paperless_id = excluded.paperless_id, dateiname = excluded.dateiname, groesse = excluded.groesse,
                         ablage_fehler = null, ablage_am = now()`;
}

/** Korrespondent für Paperless: Mitglied des Benutzers als „Nachname Vorname“, sonst der Anzeigename */
export async function korrespondentVon(db: Db, userId: string | null | undefined, anzeige: string): Promise<string> {
  if (!userId) return anzeige;
  const [m] = await db`select m.vorname, m.nachname from tco.mitglied_benutzer a join tco.mitglieder m on m.adrnr = a.adrnr where a.benutzer_id = ${userId}`;
  return m ? [m.nachname, m.vorname].filter(Boolean).join(' ') || anzeige : anzeige;
}

export interface AblageErgebnis { id: number | null; text: string; warnungen: string[]; ok: boolean }

export async function protokollAblegen(sitzungId: number, benutzer: string): Promise<AblageErgebnis> {
  const [k] = await DB`select status, paperless_id, paperless_korrespondent, freigegeben_von, art from tco.vs_sitzungen where id = ${sitzungId}`;
  if (!k) throw new BusinessError('Die Sitzung gibt es nicht (mehr).', 404);
  if (k.status !== 'FREIGEGEBEN') throw new BusinessError('In Paperless abgelegt wird das freigegebene Protokoll.');
  const v = await vereinLesen();
  if (!plAktiv(v)) return { id: null, ok: false, warnungen: [], text: 'Paperless ist nicht eingerichtet – das Protokoll wurde nicht abgelegt.' };
  try {
    const { pdf, s } = await protokollPdf(DB, v, sitzungId);
    const sig = await signaturenLesen(DB, sitzungId, { s });
    const werte = {
      nummer: s.nr, titel: s.titel, art: ART_TEXT[k.art as Art], datum: s.datum, freigeber: (k.paperless_korrespondent as string) || (k.freigegeben_von as string) || benutzer,
      signaturen: signaturStandText(sig.stand), verein: v.name, heute: heute(), benutzer,
    };
    const datei = `${s.nr.replace(/[^\w .-]/g, '_')}.pdf`;
    const pl = paperless(v);
    const warnungen: string[] = [];
    let id = Number(k.paperless_id) || null;
    if (id && !(await pl.existiert(id).catch(() => false))) id = null;
    let neu = false;
    if (id) {
      await pl.warteAufDokument(await pl.uploadVersion(id, pdf, datei, `Freigabe ${new Date().toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' })}`), 15).catch(() => null);
      warnungen.push(...(await kontextAktualisieren(pl, K.vsProtokoll, 'tco', id, werte, { benutzer, ohneNotiz: true })).warnungen);
    } else {
      neu = true;
      const r = await kontextAblegen(pl, K.vsProtokoll, 'tco', werte, pdf, datei, {
        benutzer,
        // Paperless braucht länger: Dokumentnummer im Hintergrund nachtragen
        nachlauf: {
          fertig: async (n) => {
            await DB`update tco.vs_sitzungen set paperless_id = ${n.id}, paperless_am = now(), paperless_fehler = null where id = ${sitzungId}`;
            await protokollVerknuepfen(DB, sitzungId, n.id, s.nr, pdf.length, benutzer);
          },
          fehler: (e) => { void DB`update tco.vs_sitzungen set paperless_fehler = ${(e as Error).message.slice(0, 500)} where id = ${sitzungId}`.catch(() => undefined); },
        },
      });
      id = r.id;
      warnungen.push(...r.warnungen);
    }
    await DB`update tco.vs_sitzungen set paperless_id = coalesce(${id}, paperless_id), paperless_am = case when ${id}::int is null then paperless_am else now() end,
               paperless_fehler = null where id = ${sitzungId}`;
    if (id) await protokollVerknuepfen(DB, sitzungId, id, s.nr, pdf.length, benutzer);
    const nr = id ? ` (DOKID ${String(id).padStart(6, '0')})` : '';
    return {
      id, ok: true, warnungen,
      text: id ? (neu ? `Protokoll ${s.nr} in Paperless abgelegt${nr}.` : `Neue Version des Protokolls ${s.nr} in Paperless abgelegt${nr}.`)
        : `Protokoll ${s.nr} an Paperless übergeben – die Verarbeitung dauert noch.`,
    };
  } catch (e) {
    const msg = (e as Error).message;
    await DB`update tco.vs_sitzungen set paperless_fehler = ${msg.slice(0, 500)} where id = ${sitzungId}`;
    return { id: null, ok: false, warnungen: [], text: `Das Protokoll ist freigegeben, die Ablage in Paperless ist aber fehlgeschlagen: ${msg} – bitte „In Paperless ablegen“ erneut versuchen.` };
  }
}
