/**
 * Euroflex Posteingang – Verarbeitung: E-Mail annehmen (n8n), Texterkennung, Zuordnung zum Auftrag, Ablage, Prüfliste.
 *
 * n8n liefert jede E-Mail aus dem Outlook-365-Postfach samt Anhängen (POST /eingang/mail). Das Portal legt einen Vorgang an
 * (Schlüssel Postfach + Message-ID – eine E-Mail wird nie doppelt verarbeitet), filtert Signatur-Logos und Kalenderdateien,
 * liest die Anhänge lokal (pdftotext/Tesseract), erzeugt die E-Mail selbst als PDF und ordnet sie nach Punkten einem Auftrag
 * zu (logik.ts). Eindeutige Treffer ab der Schwelle werden bei eingeschalteter Funktion „Automatisch ablegen“ sofort
 * abgelegt, alles andere steht in der Prüfliste.
 *
 * Ablage am Auftrag (Einstellung „Ablageziel“):
 *  - lokal:     Status „wartet“, der Inhalt bleibt im Portal, bis der Browser die Datei in den Ablageordner (Unterordner
 *               Eingang/) geschrieben und mit POST /eingang/dokumente/:id/uebernommen gemeldet hat – nie vorher gelöscht.
 *  - paperless: Kontext „auftrag.dokument“ (dokumente.ts), Verknüpfung in transport.auftrag_dokumente; der Inhalt bleibt nach der
 *               Aufbewahrung im Portal – mit „paperlessLoeschen“ wird er gelöscht, sobald das Dokument in Paperless liegt.
 * Fachliche Beschreibung: docs/euroflex-mailworkflows.md, Abschnitt „Eingang“.
 */
import crypto from 'node:crypto';
import { sql, withChange } from '../../../../server/src/db.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { dateityp } from '../../../../server/src/lib/dateityp.js';
import { HINWEIS_DB, hinweisBeheben, hinweisMelden } from '../../../../server/src/lib/hinweise.js';
import { eingangZeit, einordnen } from '../../../../server/src/lib/maileingang.js';
import { bildart, bildText, pdfScanText, pdfText } from '../../../../server/src/lib/texterkennung.js';
import { authHeader, eingerichtet, verbindungLesen } from '../../../../server/src/lib/verbindungen.js';
import { htmlToPdf, istPdf } from '../../../../server/src/pdf.js';
import { auftragLesen, firmaLesen } from '../data.js';
import { antwortAusMail } from '../erinnerung-antwort.js';
import { rechnungAbhaken } from '../fahrtrechnung.js';
import { dokumentAblegen, dubletteUebernehmen, mimeTyp, paperlessFirma } from '../dokumente.js';
import { duplikatVon } from '../paperless-auftrag.js';
import { ANWENDUNG } from '../mailversand.js';
import { workflowEinstellungen } from '../mailworkflows.js';
import { analyseOptionen, bildAnalysieren, firmierungHinweise, pdfAnalysieren, reklamationEntwurf, type AnalyseOptionen, type Rolle, type Teil } from './rechnung.js';
import type { Firmierung, Seite } from './rechnungspruefung.js';
import {
  IN_PAPERLESS_STATUS, inhaltBehalten, inhaltBehaltenPaperless, loeschenNachTagen, nachladenZuordnen, paperlessLoeschbar, ZUGEORDNET_ERLEDIGT, type Aufbewahrung, type FehlendesDokument,
} from './aufbewahrung.js';
import {
  absender, absenderTreffer, bewerten, dateinameSicher, entscheiden, herkunftNummer, herkunftReferenz, herkunftText, htmlText, mailDateiname, mailHtml, messageIds,
  nummernVorrang, objektAuftrag, PUNKTE, quellenNummern, referenzImText, relevanterAnhang, suchQuellen, speicherWarnung, V_MAILEINGANG, type Entscheidung, type Kandidat, type Treffer,
} from './logik.js';
import { heute } from '../../../../server/src/datum.js';

/** Name für automatische Bearbeitung (n8n-Lieferung, Neubewertung ohne Benutzer) */
export const SYSTEM = 'Posteingang (automatisch)';
/** SQL: das Dokument liegt in Paperless (wie inPaperless in aufbewahrung.ts) */
const inPaperlessSql = () => sql`(status = any(${[...IN_PAPERLESS_STATUS]}) and ziel = 'paperless' and paperless_id is not null)`;
const MAX_TEXT = 200_000;
const MAX_OCR = 200_000;
/** größere Dateien werden nicht gelesen (Laufzeit) */
const MAX_OCR_BYTES = 15 * 1024 * 1024;

export interface EingangMail {
  postfach: string;
  graph_id: string | null;
  message_id: string;
  in_reply_to: string | null;
  references: string | null;
  /** Kopfzeile Auto-Submitted (optional) – Abwesenheitsnotizen werden nicht abgelegt */
  auto: string | null;
  von: string;
  an: string;
  betreff: string;
  datum: string | null;
  text: string;
  html: string;
  anhaenge: { name: string; mime: string | null; inhalt: string }[];
}

export type VorgangStatus = 'neu' | 'pruefen' | 'fehler' | 'abgelegt' | 'ignoriert';
export type DokStatus = 'neu' | 'wartet' | 'uebernommen' | 'abgelegt' | 'dublette' | 'ignoriert' | 'fehler';
/** Dokumente, die am Auftrag liegen (bzw. auf die Übernahme in den Ablageordner warten) */
const AM_AUFTRAG: DokStatus[] = ['wartet', 'uebernommen', 'abgelegt', 'dublette'];
const OFFEN: DokStatus[] = ['neu', 'fehler'];

export interface MailAntwort {
  vorgang: number;
  status: 'abgelegt' | 'pruefen' | 'ignoriert' | 'doppelt' | 'fehler';
  auftragsnr: string | null;
  /** n8n: E-Mail bleibt in ihrem Outlook-Ordner und wird nur als gelesen markiert (ordner immer null – nicht mehr verschieben) */
  aktion: { ordner: null; gelesen: true };
}

const sha = (b: Buffer | string) => crypto.createHash('sha256').update(b).digest('hex');
const tagBerlin = (d: Date) => d.toLocaleString('sv-SE', { timeZone: 'Europe/Berlin' }).slice(0, 10);
const zeitBerlin = (d: Date) => d.toLocaleString('sv-SE', { timeZone: 'Europe/Berlin' }).slice(0, 16);
const meldung = (e: unknown) => String((e as Error)?.message ?? e).replace(/\s+/g, ' ').trim().slice(0, 1000);

/** Message-ID ohne spitze Klammern, klein; fehlt sie, ein stabiler Ersatz aus Absender, Betreff und Datum */
export function mailSchluessel(m: Pick<EingangMail, 'message_id' | 'von' | 'betreff' | 'datum'>): string {
  const id = m.message_id.trim().replace(/^<|>$/g, '').trim().toLowerCase();
  return id || `ohne-id-${sha(`${m.von}|${m.betreff}|${m.datum ?? ''}`).slice(0, 32)}`;
}

/** Behandlung der E-Mail in Outlook: nie verschieben, nur als gelesen markieren (abgerufen werden nur ungelesene) */
export const MAIL_AKTION = { ordner: null, gelesen: true } as const;

// ---------------------------------------------------------------- Texterkennung

interface Gelesen { text: string; hinweis: string | null; rolle?: Rolle | null; seiten?: Seite[] | null; pruefung?: Firmierung | null; teile?: Teil[] }

/**
 * Text eines Anhangs lokal lesen (PDF: Textebene, Bild: Tesseract); Fehler ergeben einen Hinweis, keinen Abbruch.
 * Mit `analyse` (Eingangsrechnungen) wird ein PDF seitenweise gelesen, eingeordnet, bei eindeutiger Mischung aus Rechnung,
 * Ablieferbelegen und eigenem Transportauftrag aufgeteilt und der Rechnungsempfänger geprüft (rechnung.ts).
 */
async function texterkennen(a: { datei: string; mime: string; daten: Buffer }, analyse: AnalyseOptionen | null = null): Promise<Gelesen> {
  if (a.daten.length > MAX_OCR_BYTES) return { text: '', hinweis: 'Texterkennung übersprungen (Datei größer als 15 MB).' };
  try {
    if (istPdf(a.mime, a.datei)) {
      const an = analyse ? await pdfAnalysieren(a.datei, a.daten, analyse).catch(() => null) : null;
      if (an) {
        // für die Zuordnung zählt wie bisher der Text der ersten drei Seiten
        const t = an.texte.slice(0, 3).join('\n').trim();
        const scan = an.gescannt ? (t ? 'Gescanntes PDF – Text per Texterkennung gelesen.' : 'PDF ohne Textebene – kein Text erkannt.') : !t ? 'PDF ohne Textebene – kein Text erkannt.' : null;
        return { text: t, hinweis: [an.hinweis, scan].filter(Boolean).join(' ') || null, rolle: an.rolle, seiten: an.seiten, pruefung: an.pruefung, teile: an.teile };
      }
      const t = (await pdfText(a.daten)).trim();
      if (t) return { text: t, hinweis: null };
      // gescanntes PDF ohne Textebene: Seiten als Bild rendern und mit Tesseract lesen
      const s = (await pdfScanText(a.daten)).trim();
      return { text: s, hinweis: s ? 'Gescanntes PDF – Text per Texterkennung gelesen.' : 'PDF ohne Textebene – kein Text erkannt.' };
    }
    if (bildart(a.daten)) {
      const t = (await bildText(a.daten)).trim();
      return { text: t, hinweis: null, ...(analyse && t ? bildAnalysieren(t, analyse) : {}) };
    }
    return { text: '', hinweis: null };
  } catch (e) {
    return { text: '', hinweis: `Texterkennung: ${meldung(e)}` };
  }
}

// ---------------------------------------------------------------- Zuordnung

interface Suche {
  betreff: string;
  text: string;
  /** Absenderadresse (klein) */
  adresse: string;
  dateien: string[];
  /** erkannter Text je Dokument (Anhang) – für die Fundstelle mit Dateinamen */
  ocr: { datei: string; text: string }[];
  /** Treffer „Antwort auf eine eigene E-Mail“ – beim Eingang aus In-Reply-To/References, beim Neubewerten aus dem Vorgang */
  antwort: Treffer[];
}

/** Antwort auf eine E-Mail des Portals: In-Reply-To/References ↔ core.mail_protokoll.message_id (Anwendung Euroflex) */
async function antwortTreffer(inReplyTo: string | null, references: string | null): Promise<Treffer[]> {
  const ids = messageIds(inReplyTo, references);
  if (!ids.length) return [];
  const rows = await sql`select objekt from core.mail_protokoll where anwendung = ${ANWENDUNG} and message_id = any(${ids}) order by id desc`;
  const nummern = [...new Set(rows.map((r) => objektAuftrag(r.objekt as string | null)).filter((x): x is string => !!x))];
  if (!nummern.length) return [];
  const da = await sql`select auftragsnr from transport.auftraege where auftragsnr = any(${nummern})`;
  return da.map((r) => ({ auftragsnr: r.auftragsnr as string, art: 'antwort' as const, punkte: PUNKTE.antwort, grund: `Antwort auf eine E-Mail des Portals zu Auftrag ${r.auftragsnr}` }));
}

/**
 * Treffer suchen – zuerst Auftrags- und Rechnungsnummern (JJJJ_NNNN in Betreff, Mailtext, Dateinamen und Texterkennung der
 * Dokumente, mit allen Fundstellen in der Begründung), dann Order-/Ladenummern und Absender. Gibt es eine Nummer, zählen nur
 * noch die so gefundenen Aufträge (nummernVorrang). Zusammengerechnet wird in logik.ts.
 */
async function trefferSuchen(q: Suche): Promise<Treffer[]> {
  const treffer: Treffer[] = [...q.antwort];
  const quellen = suchQuellen(q);

  // 1. Auftragsnummer bzw. Rechnungsnummer (faktura), die es gibt
  const nummern = quellenNummern(...quellen);
  if (nummern.length) {
    const da = await sql`
      select auftragsnr, auftragsnr as nr, 'Auftragsnummer' as art from transport.auftraege where auftragsnr = any(${nummern})
      union all
      select auftragsnr, faktura, 'Rechnungsnummer' from transport.auftraege where faktura = any(${nummern})
      order by 1 desc limit 200`;
    for (const r of da) {
      const nr = r.nr as string;
      const auftrag = r.auftragsnr as string;
      const wo = herkunftText(herkunftNummer(quellen, nr));
      treffer.push({
        auftragsnr: auftrag, art: 'nummer', punkte: PUNKTE.nummer,
        grund: r.art === 'Auftragsnummer' ? `Auftragsnummer ${nr} – ${wo}` : `Rechnungsnummer ${nr} (Auftrag ${auftrag}) – ${wo}`,
      });
    }
  }

  // 2. Order-, Lade- (Auftrag und Stops) und Rechnungsnummer in anderem Format (bei einer Nummer nur noch als Zusatz für denselben
  //    Auftrag, siehe 3.): grob in der Datenbank vorfiltern, Wortgrenze hier
  const heuhaufen = quellen.map((x) => x.text).join('\n').replace(/\s+/g, ' ').toLowerCase().slice(0, 2_000_000);
  if (heuhaufen.trim()) {
    const refs = await sql`
      select auftragsnr, art, wert from (
        select auftragsnr, 'Ordernummer' as art, ordernummer as wert from transport.auftraege where ordernummer is not null
        union all select auftragsnr, 'Ladenummer', ladenummer from transport.auftraege where ladenummer is not null
        union all select auftragsnr, 'Ladenummer', ladenummer from transport.stops where ladenummer is not null
        union all select auftragsnr, 'Rechnungsnummer', faktura from transport.auftraege where faktura is not null
      ) r
      where length(btrim(wert)) >= 4 and wert ~ '[0-9]' and strpos(${heuhaufen}, regexp_replace(lower(btrim(wert)), '\\s+', ' ', 'g')) > 0
      limit 500`;
    for (const r of refs) {
      const wert = String(r.wert).trim();
      // dieselbe Rechnungsnummer zählt nicht zweimal (schon als Nummer gefunden)
      if (nummern.includes(wert) || !referenzImText(heuhaufen, wert)) continue;
      treffer.push({ auftragsnr: r.auftragsnr as string, art: 'referenz', punkte: PUNKTE.referenz, grund: `${r.art} ${wert} – ${herkunftText(herkunftReferenz(quellen, wert))}` });
    }
  }

  // Absender = E-Mail von Kunde, Unternehmer (auch weiterer Fahrten) oder Rechnungsempfänger eines offenen Auftrags
  if (q.adresse.includes('@')) {
    const offen = await sql`
      with adr as (
        select adrnr from transport.adressen
         where ${q.adresse} = any(regexp_split_to_array(lower(btrim(coalesce(email, ''))), '[\\s,;]+'))
      )
      select a.auftragsnr from transport.auftraege a
       where a.abgeschlossen_am is null
         and (a.faktura is null or a.fakturadatum >= current_date - 90)
         and (a.kunde in (select adrnr from adr) or a.unternehmer in (select adrnr from adr) or a.rechnungsempfaenger in (select adrnr from adr)
              or exists (select 1 from transport.fahrten f where f.auftragsnr = a.auftragsnr and f.unternehmer in (select adrnr from adr)))
       order by a.auftragsnr desc
       limit 200`;
    treffer.push(...absenderTreffer(offen.map((r) => r.auftragsnr as string), q.adresse));
  }
  // 3. Gibt es eine Nummer (oder ist es eine Antwort), bleiben nur diese Aufträge – der Absender kann dort noch Punkte geben
  return nummernVorrang(treffer);
}

async function zuordnen(q: Suche): Promise<{ kandidaten: Kandidat[]; ent: Entscheidung }> {
  const e = (await workflowEinstellungen()).eingang;
  const kandidaten = bewerten(await trefferSuchen(q));
  return { kandidaten, ent: entscheiden(kandidaten, e.schwelle) };
}

// ---------------------------------------------------------------- Ablage

interface AblageErgebnis { abgelegt: number; wartet: number; dubletten: number; fehler: string[] }

/**
 * Offene Dokumente eines Vorgangs am Auftrag ablegen (Ablageziel aus den Einstellungen). dokIds = null: alle offenen.
 * Ein Vorgang gehört zu genau einem Auftrag – liegen schon Dokumente an einem anderen, wird abgelehnt.
 */
export async function ablegen(vorgangId: number | string, auftragsnr: string, dokIds: number[] | null, wer: string): Promise<AblageErgebnis> {
  const [v] = await sql`select id, auftragsnr, von, betreff from transport.eing_vorgaenge where id = ${vorgangId}`;
  if (!v) throw new BusinessError('Den Vorgang gibt es nicht (mehr).', 404);
  const [auftrag] = await sql`select auftragsnr from transport.auftraege where auftragsnr = ${auftragsnr}`;
  if (!auftrag) throw new BusinessError(`Auftrag ${auftragsnr} nicht gefunden.`, 404);
  if (v.auftragsnr && v.auftragsnr !== auftragsnr) {
    const [schon] = await sql`select 1 from transport.eing_dokumente where vorgang_id = ${vorgangId} and status = any(${AM_AUFTRAG}) limit 1`;
    if (schon) throw new BusinessError(`Dokumente dieser E-Mail liegen bereits am Auftrag ${v.auftragsnr} – weitere können nur dort abgelegt werden.`);
  }
  // wer die Ablage bestätigt hat (Kennzeichnung im Posteingang)
  await sql`update transport.eing_vorgaenge set auftragsnr = ${auftragsnr}, abgelegt_von = ${wer}, vorgemerkt_am = null, vorgemerkt_von = null, vorgemerkt_dokumente = null where id = ${vorgangId}`;

  const docs = await sql`
    select id, datei, mime, sha256, inhalt, rolle, ocr_text from transport.eing_dokumente
     where vorgang_id = ${vorgangId} and status = any(${OFFEN}) ${dokIds ? sql`and id = any(${dokIds})` : sql``}
     order by id`;
  if (dokIds && docs.length !== new Set(dokIds).size) throw new BusinessError('Mindestens ein Dokument gehört nicht zu diesem Vorgang oder ist schon erledigt.');

  const e = (await workflowEinstellungen()).eingang;
  const erg: AblageErgebnis = { abgelegt: 0, wartet: 0, dubletten: 0, fehler: [] };
  let paperlessDaten: { firma: Awaited<ReturnType<typeof firmaLesen>>; a: Parameters<typeof dokumentAblegen>[1] } | null = null;
  for (const d of docs) {
    const id = d.id as string;
    const setzen = (status: DokStatus, s: { ziel?: string | null; paperless_id?: number | null; hinweis?: string | null; inhaltLoeschen?: boolean }) => sql`
      update transport.eing_dokumente set status = ${status}, ziel = ${s.ziel ?? null}, paperless_id = ${s.paperless_id ?? null}, hinweis = ${s.hinweis ?? null},
             inhalt = ${s.inhaltLoeschen ? null : sql`inhalt`}, bearbeitet_am = now(), bearbeitet_von = ${wer}
       where id = ${id}`;
    // Rechnung eines Unternehmers liegt am Auftrag: bei der passenden Fahrt „Rechnung da“ abhaken (nur, wenn eindeutig)
    const abhaken = async () => {
      if (d.rolle !== 'rechnung') return;
      await withChange({ userId: null, username: wer, action: 'EINGANG_ABLEGEN' }, (tx) => rechnungAbhaken(tx, auftragsnr,
        { id, datei: d.datei as string, text: (d.ocr_text as string | null) ?? '' }, { betreff: (v.betreff as string | null) ?? '', von: absender(v.von as string | null).adresse }))
        .catch(() => undefined); // der Haken ist eine Zugabe – die Ablage darf daran nicht scheitern
    };
    if (!d.inhalt) {
      await setzen('fehler', { hinweis: 'Der Inhalt liegt nicht mehr vor – die E-Mail muss neu eingelesen werden.' });
      erg.fehler.push(`${d.datei}: Inhalt fehlt`);
      continue;
    }
    // Dublette: dieselbe Datei liegt schon an diesem Auftrag (auch aus einer anderen E-Mail)
    const [dub] = d.sha256 ? await sql`
      select d.id from transport.eing_dokumente d join transport.eing_vorgaenge v on v.id = d.vorgang_id
       where v.auftragsnr = ${auftragsnr} and d.sha256 = ${d.sha256} and d.id <> ${id} and d.status = any(${AM_AUFTRAG.filter((s) => s !== 'dublette')})
       limit 1` : [];
    if (dub) {
      await setzen('dublette', { hinweis: `Liegt bereits am Auftrag ${auftragsnr} (Dokument ${dub.id}).`, inhaltLoeschen: !inhaltBehalten(e) });
      erg.dubletten++;
      continue;
    }
    if (e.ablageziel === 'lokal') {
      await setzen('wartet', { ziel: 'lokal', hinweis: null });
      await abhaken();
      erg.wartet++;
      continue;
    }
    try {
      if (!paperlessDaten) {
        const a = await auftragLesen(auftragsnr);
        const name = (x: { kundenname: string; kundenname2: string | null } | null) => (x ? [x.kundenname, x.kundenname2].filter(Boolean).join(' ').trim() || null : null);
        paperlessDaten = {
          firma: await firmaLesen(),
          a: { auftragsnr, kunde: name(a.kundeAdr), unternehmer: name(a.unternehmerAdr), kennzeichen: a.kennzeichen, ordernummer: a.ordernummer, datum: heute(), benutzer: wer },
        };
      }
      const p = await dokumentAblegen(paperlessDaten.firma, paperlessDaten.a, d.datei as string, d.inhalt as string);
      await withChange({ userId: null, username: wer, action: 'EINGANG_ABLEGEN' }, (tx) => tx`
        insert into transport.auftrag_dokumente (auftragsnr, doc_id, titel, datei, erstellt_von)
        values (${auftragsnr}, ${p.id}, ${p.titel}, ${p.datei}, ${wer}) on conflict do nothing`);
      // Paperless hat das Dokument angenommen (Nummer liegt vor): mit „paperlessLoeschen“ braucht das Portal keine zweite Kopie
      await setzen('abgelegt', { ziel: 'paperless', paperless_id: p.id, hinweis: p.warnungen.join(' ') || null, inhaltLoeschen: !inhaltBehaltenPaperless(e) });
      await abhaken();
      erg.abgelegt++;
    } catch (x) {
      // Paperless kennt die Datei schon (z. B. der eigene Transportauftrag, den der Empfänger zurückschickt): kein Fehler –
      // das vorhandene Dokument wird mit dem Auftrag verknüpft und der Anhang als Dublette geführt
      const dup = duplikatVon(meldung(x));
      const vorhanden = dup !== null && paperlessDaten
        ? await dubletteUebernehmen(paperlessDaten.firma, dup, auftragsnr, d.datei as string).catch(() => null) : null;
      if (vorhanden) {
        await withChange({ userId: null, username: wer, action: 'EINGANG_ABLEGEN' }, (tx) => tx`
          insert into transport.auftrag_dokumente (auftragsnr, doc_id, titel, datei, erstellt_von)
          values (${auftragsnr}, ${vorhanden.id}, ${vorhanden.titel}, ${vorhanden.datei}, ${wer}) on conflict do nothing`);
        await setzen('dublette', {
          ziel: 'paperless', paperless_id: vorhanden.id, inhaltLoeschen: !inhaltBehaltenPaperless(e),
          hinweis: [`Liegt bereits in Paperless (Dokument ${vorhanden.id}) – mit Auftrag ${auftragsnr} verknüpft.`, ...vorhanden.warnungen].join(' '),
        });
        await abhaken();
        erg.dubletten++;
        continue;
      }
      await setzen('fehler', { hinweis: meldung(x) });
      erg.fehler.push(`${d.datei}: ${meldung(x)}`);
    }
  }
  await abschliessen(vorgangId);
  await speicherPruefen();
  return erg;
}

/** Status des Vorgangs aus seinen Dokumenten; abgeschlossen (abgelegt/ignoriert) → Mailtext löschen */
export async function abschliessen(vorgangId: number | string): Promise<VorgangStatus> {
  const docs = await sql`select status from transport.eing_dokumente where vorgang_id = ${vorgangId}`;
  const s = docs.map((d) => d.status as DokStatus);
  const status: VorgangStatus = s.includes('fehler') ? 'fehler' : s.includes('neu') ? 'pruefen'
    : s.some((x) => AM_AUFTRAG.includes(x)) ? 'abgelegt' : 'ignoriert';
  const fertig = status === 'abgelegt' || status === 'ignoriert';
  const [v] = await sql`
    update transport.eing_vorgaenge set status = ${status},
           abgeschlossen_am = ${fertig ? sql`coalesce(abgeschlossen_am, now())` : null},
           text = ${fertig ? null : sql`text`}
     where id = ${vorgangId}
     returning von, betreff, hinweis`;
  await pruefHinweis(vorgangId, fertig ? null : { status, von: (v?.von as string) ?? '', betreff: (v?.betreff as string) ?? '', hinweis: (v?.hinweis as string | null) ?? null });
  return status;
}

/** Arbeitsvorrat: je E-Mail in der Prüfliste ein Hinweis, der mit dem Abschluss des Vorgangs von selbst verschwindet */
async function pruefHinweis(vorgangId: number | string, offen: { status: VorgangStatus; von: string; betreff: string; hinweis: string | null } | null): Promise<void> {
  try {
    if (!offen) return await hinweisBeheben('transport', 'EINGANG_PRUEFEN', String(vorgangId));
    await hinweisMelden(HINWEIS_DB, {
      modul: 'transport', quelle: 'EINGANG_PRUEFEN', objekt: String(vorgangId), bereich: 'Posteingang', recht: 'transport.eingang:edit',
      art: offen.status === 'fehler' ? 'Posteingang: Ablage fehlgeschlagen' : 'Posteingang: E-Mail prüfen',
      titel: `${offen.betreff || '(ohne Betreff)'} – ${offen.von}`, text: offen.hinweis ?? '', state: offen.status === 'fehler' ? 'Negative' : 'Critical',
      icon: offen.status === 'fehler' ? 'error' : 'inbox', pfad: '/transport/posteingang',
    });
  } catch { /* der Hinweis ist eine Zugabe – die Verarbeitung darf daran nicht scheitern */ }
}

// ---------------------------------------------------------------- Eingang (n8n)

async function antwortVon(vorgangId: number | string, doppelt: boolean): Promise<MailAntwort> {
  const [v] = await sql`select id, status, auftragsnr, mail_aktion from transport.eing_vorgaenge where id = ${vorgangId}`;
  if (!v) throw new BusinessError('Den Vorgang gibt es nicht (mehr).', 404);
  const status = doppelt ? 'doppelt' : v.status === 'neu' ? 'pruefen' : (v.status as MailAntwort['status']);
  return { vorgang: Number(v.id), status, auftragsnr: (v.auftragsnr as string | null) ?? null, aktion: MAIL_AKTION };
}

export interface NeuDok { art: 'anhang' | 'mail'; datei: string; mime: string; daten: Buffer; ocr: string; hinweis: string | null; rolle?: Rolle | null; seiten?: Seite[] | null; pruefung?: Firmierung | null; teile?: Teil[] }

/** Anhänge der Lieferung dekodieren; Signatur-Logos, Kalender- und Signaturdateien herausfiltern */
function anhaengeLesen(m: EingangMail) {
  return m.anhaenge.map((a) => {
    const daten = Buffer.from(a.inhalt.replace(/^data:[^,]*,/, ''), 'base64');
    const name = dateinameSicher(a.name, 'anhang');
    // Typ aus dem Inhalt vor dem gelieferten (oft „application/octet-stream“) – sonst zeigt der Browser die Datei nicht an
    return { name, mime: dateityp(name, a.mime || mimeTyp(name), daten), daten, groesse: daten.length };
  }).filter(relevanterAnhang);
}

/**
 * Schon bekannte E-Mail erneut geliefert (z. B. in Outlook wieder in den Posteingang gelegt und als ungelesen markiert):
 * Dokumente, deren Inhalt im Portal fehlt (gelöscht vor der dauerhaften Aufbewahrung), werden aus der Lieferung wieder
 * aufgefüllt – Anhänge über Prüfsumme bzw. Dateinamen, die E-Mail als PDF wird neu erzeugt. Ignorierte bleiben leer.
 */
export async function inhalteNachladen(vorgangId: number | string, m: EingangMail): Promise<number> {
  // mit „paperlessLoeschen“ fehlt der Inhalt in Paperless abgelegter Dateien mit Absicht – nicht wieder auffüllen
  const ohnePaperless = (await workflowEinstellungen()).eingang.paperlessLoeschen;
  const fehlend = await sql`
    select id::int as id, art, datei, sha256 from transport.eing_dokumente
     where vorgang_id = ${vorgangId} and inhalt is null and status <> 'ignoriert' and teil_von is null
       ${ohnePaperless ? sql`and not (${inPaperlessSql()}) ` : sql``}order by id`;
  if (!fehlend.length) return 0;
  const anhaenge = anhaengeLesen(m);
  const geliefert = anhaenge.map((a) => ({ name: a.name, sha256: sha(a.daten) }));
  let n = 0;
  for (const z of nachladenZuordnen(fehlend as unknown as FehlendesDokument[], geliefert)) {
    const a = anhaenge[z.index];
    await sql`update transport.eing_dokumente set inhalt = ${a.daten.toString('base64')}, groesse = ${a.daten.length}, sha256 = ${geliefert[z.index].sha256}
               where id = ${z.id} and inhalt is null`;
    n++;
  }
  const mails = fehlend.filter((d) => d.art === 'mail');
  if (mails.length) {
    const text = (m.text || htmlText(m.html)).slice(0, MAX_TEXT);
    const zeit = eingangZeit(m.datum);
    const html = mailHtml({ von: m.von, an: m.an, betreff: m.betreff, datum: zeitBerlin(zeit), text, anhaenge: anhaenge.map((a) => a.name) });
    const pdf = await htmlToPdf(html);
    for (const d of mails) {
      await sql`update transport.eing_dokumente set inhalt = ${pdf.toString('base64')}, groesse = ${pdf.length}, sha256 = ${sha(pdf)}
                 where id = ${d.id} and inhalt is null`;
      n++;
    }
  }
  return n;
}

/**
 * Dokument eines Vorgangs anlegen. Wurde ein PDF aufgeteilt (teile), bleibt das Original unverändert im Portal – Rolle
 * „original“, Status „ignoriert“ (wird nicht abgelegt) – und die Teile „Rechnung“ und „Ablieferbelege“ stehen offen daneben.
 */
export async function dokumentAnlegen(vorgangId: number | string, d: NeuDok): Promise<number> {
  const teile = d.teile ?? [];
  const original = teile.length > 0;
  const json = (x: unknown) => (x ? sql.json(x as never) : null);
  const [r] = await sql`
    insert into transport.eing_dokumente (vorgang_id, art, datei, mime, groesse, sha256, inhalt, ocr_text, status, hinweis, rolle, seiten, pruefung)
    values (${vorgangId}, ${d.art}, ${d.datei}, ${d.mime}, ${d.daten.length}, ${sha(d.daten)}, ${d.daten.toString('base64')}, ${d.ocr || null},
            ${original ? 'ignoriert' : 'neu'}, ${d.hinweis}, ${original ? 'original' : d.rolle ?? null}, ${json(d.seiten)}, ${json(d.pruefung)})
    returning id::int as id`;
  for (const t of teile) await teilAnlegen(vorgangId, r.id as number, t);
  return r.id as number;
}

export async function teilAnlegen(vorgangId: number | string, originalId: number, t: Teil): Promise<void> {
  await sql`
    insert into transport.eing_dokumente (vorgang_id, art, datei, mime, groesse, sha256, inhalt, ocr_text, status, rolle, seiten, pruefung, teil_von)
    values (${vorgangId}, 'anhang', ${t.datei}, 'application/pdf', ${t.daten.length}, ${sha(t.daten)}, ${t.daten.toString('base64')}, ${t.ocr || null},
            'neu', ${t.rolle}, ${sql.json(t.seiten as never)}, ${t.pruefung ? sql.json(t.pruefung as never) : null}, ${originalId})`;
}

const FIRMIERUNG_KOPF = 'Rechnungsempfänger prüfen – ';
/**
 * Hinweis des Vorgangs um die Firmierungsprüfung ergänzen (ein früherer Satz dazu wird ersetzt). entwurf: bei einer Rechnung an
 * eine frühere Firmierung gleich die Reklamation als Entwurf anlegen – ein Fehler dabei wird im Hinweis genannt.
 */
export async function firmierungMelden(vorgangId: number | string, entwurf: boolean): Promise<void> {
  const saetze = await firmierungHinweise(vorgangId);
  const [v] = await sql`select hinweis, reklamation_am from transport.eing_vorgaenge where id = ${vorgangId}`;
  const rest = String(v?.hinweis ?? '').split(FIRMIERUNG_KOPF)[0].trim();
  let zusatz = '';
  if (entwurf && !v?.reklamation_am) {
    const [alt] = await sql`select 1 from transport.eing_dokumente where vorgang_id = ${vorgangId} and status in ('neu', 'fehler') and pruefung->>'ergebnis' = 'alt' limit 1`;
    if (alt) {
      try { zusatz = ` ${(await reklamationEntwurf(vorgangId, SYSTEM)).text}`; } catch (x) { zusatz = ` Reklamations-Entwurf nicht angelegt: ${meldung(x)}`; }
    }
  }
  const hinweis = [rest, saetze.length ? `${FIRMIERUNG_KOPF}${saetze.join(' ')}${zusatz}` : ''].filter(Boolean).join(' ') || null;
  await sql`update transport.eing_vorgaenge set hinweis = ${hinweis} where id = ${vorgangId}`;
}

/**
 * Originale aufgeteilter PDFs löschen, sobald keiner ihrer Teile mehr einen Inhalt im Portal hat: ignoriert, Aufbewahrung
 * abgelaufen oder – mit „paperlessLoeschen“ – in Paperless abgelegt und deshalb im Portal gelöscht. Solange auch nur ein Teil
 * noch im Portal liegt (offen, von Paperless nicht bestätigt), bleibt das Original. Liefert die Zahl der gelöschten Originale.
 */
async function originaleAufraeumen(): Promise<number> {
  const r = await sql`
    update transport.eing_dokumente o set inhalt = null
     where o.rolle = 'original' and o.inhalt is not null
       and not exists (select 1 from transport.eing_dokumente t where t.teil_von = o.id and t.inhalt is not null)`;
  return r.count;
}

/** E-Mail von n8n annehmen, zuordnen und – wenn eindeutig – ablegen. Antwort laut Vertrag: Vorgang, Status, Auftrag, Ordner. */
export async function mailVerarbeiten(m: EingangMail): Promise<MailAntwort> {
  const postfach = m.postfach.trim().toLowerCase();
  const schluessel = mailSchluessel(m);
  const [alt] = await sql`select id from transport.eing_vorgaenge where postfach = ${postfach} and message_id = ${schluessel}`;
  if (alt) {
    try { await inhalteNachladen(alt.id as string, m); } catch { /* Nachladen ist eine Zugabe – die Antwort an n8n bleibt „doppelt“ */ }
    return antwortVon(alt.id as string, true);
  }

  const e = (await workflowEinstellungen()).eingang;
  const ab = absender(m.von);
  const text = (m.text || htmlText(m.html)).slice(0, MAX_TEXT);
  const zeit = eingangZeit(m.datum);
  const hinweise: string[] = [];

  const anhaenge = anhaengeLesen(m);

  // Abwesenheitsnotizen und Unzustellbar-Meldungen ohne Anhang werden nicht abgelegt
  const art = einordnen({ von: m.von, betreff: m.betreff, auto: m.auto });
  // Antwort eines Frachtführers auf die Erinnerung (Referenz „EF-…“): Rückmeldung übernehmen. Ist alles eindeutig und hängt nichts
  // an, braucht die E-Mail niemand mehr zu prüfen. Ein Fehler darf den Eingang nicht aufhalten – dann prüft ein Mensch.
  const rueck = art === 'antwort' ? await antwortAusMail({ von: ab.adresse, betreff: m.betreff, text, zeit })
    .catch((x) => ({ erledigt: false, hinweis: `Rückmeldung des Frachtführers nicht übernommen: ${meldung(x)}` })) : null;
  const erledigt = !!rueck?.erledigt && !anhaenge.length;
  const ignorieren = erledigt || (art !== 'antwort' && !anhaenge.length);

  const dokumente: NeuDok[] = [];
  if (!ignorieren) {
    // Eingangsrechnungen: seitenweise einordnen, aufteilen, Firmierung prüfen – nur mit Texterkennung
    const analyse = e.ocr && (e.rechnungAufteilen || e.firmierungPruefen) ? await analyseOptionen(e) : null;
    for (const a of anhaenge) {
      const t: Gelesen = e.ocr ? await texterkennen({ datei: a.name, mime: a.mime, daten: a.daten }, analyse) : { text: '', hinweis: null };
      dokumente.push({
        art: 'anhang', datei: a.name, mime: a.mime, daten: a.daten, ocr: t.text.slice(0, MAX_OCR), hinweis: t.hinweis,
        rolle: t.rolle ?? null, seiten: t.seiten ?? null, pruefung: t.pruefung ?? null, teile: t.teile ?? [],
      });
    }
    if (e.mailAlsPdf) {
      try {
        const html = mailHtml({ von: m.von, an: m.an, betreff: m.betreff, datum: zeitBerlin(zeit), text, anhaenge: anhaenge.map((a) => a.name) });
        dokumente.push({ art: 'mail', datei: mailDateiname(tagBerlin(zeit), m.betreff), mime: 'application/pdf', daten: await htmlToPdf(html), ocr: '', hinweis: null });
      } catch (x) {
        hinweise.push(`E-Mail nicht als PDF erzeugt: ${meldung(x)}`);
      }
    }
  }

  // Zuordnung
  const antwort = await antwortTreffer(m.in_reply_to, m.references);
  const { kandidaten, ent } = ignorieren
    ? { kandidaten: [] as Kandidat[], ent: null }
    : await zuordnen({ betreff: m.betreff, text, adresse: ab.adresse, dateien: anhaenge.map((a) => a.name), ocr: dokumente.filter((d) => d.ocr).map((d) => ({ datei: d.datei, text: d.ocr })), antwort });
  if (rueck) hinweise.push(rueck.hinweis);
  if (erledigt) { /* Hinweis steht schon da */ } else if (ignorieren) hinweise.unshift(`${art === 'unzustellbar' ? 'Unzustellbar-Meldung' : 'Abwesenheitsnotiz'} – nicht abgelegt.`);
  else if (!dokumente.length) hinweise.unshift('Keine Dokumente (keine Anhänge, E-Mail als PDF ist abgeschaltet) – nichts abzulegen.');
  if (ent?.hinweis && dokumente.length) hinweise.push(ent.hinweis);
  // „Antwort“-Treffer bleiben an den Kandidaten stehen (Neubewertung ohne Kopfzeilen); ohne Begründung kein Kandidat
  const kand = kandidaten.length ? kandidaten : antwort.length ? bewerten(antwort) : [];

  const status: VorgangStatus = ignorieren || !dokumente.length ? 'ignoriert' : 'neu';
  const [v] = await sql`
    insert into transport.eing_vorgaenge (postfach, message_id, graph_id, von, von_name, an, betreff, datum, status, hinweis, text,
                                          auftragsnr, punkte, begruendung, kandidaten, abgeschlossen_am)
    values (${postfach}, ${schluessel}, ${m.graph_id}, ${ab.adresse || m.von.slice(0, 500)}, ${ab.name || null}, ${m.an.slice(0, 2000)}, ${m.betreff.slice(0, 1000)},
            ${zeit}, ${status}, ${hinweise.join(' ') || null}, ${status === 'ignoriert' ? null : text || null},
            ${ent?.auftragsnr ?? null}, ${ent?.punkte ?? 0}, ${sql.json((ent?.begruendung ?? []) as never)}, ${sql.json(kand as never)},
            ${status === 'ignoriert' ? sql`now()` : null})
    on conflict (postfach, message_id) do nothing
    returning id`;
  if (!v) {
    const [da] = await sql`select id from transport.eing_vorgaenge where postfach = ${postfach} and message_id = ${schluessel}`;
    return antwortVon(da.id as string, true);
  }
  const vorgangId = v.id as string;

  for (const d of dokumente) await dokumentAnlegen(vorgangId, d);

  let endstatus: VorgangStatus = status;
  if (status === 'neu') {
    // Rechnung an eine frühere Firmierung bzw. unklarer Empfänger: Hinweis am Vorgang, auf Wunsch gleich der Reklamations-Entwurf
    await firmierungMelden(vorgangId, e.firmierungAktion === 'entwurf');
    // nie automatisch ablegen: der Vorschlag steht in der Prüfliste, bis ihn jemand bestätigt
    endstatus = await abschliessen(vorgangId);
  }
  await sql`update transport.eing_vorgaenge set mail_aktion = ${sql.json(MAIL_AKTION as never)} where id = ${vorgangId}`;
  await speicherPruefen();
  return antwortVon(vorgangId, false);
}

// ---------------------------------------------------------------- Prüfliste

async function vorgangOffen(id: number) {
  const [v] = await sql`select id, status, auftragsnr, betreff, text, von, kandidaten from transport.eing_vorgaenge where id = ${id}`;
  if (!v) throw new BusinessError('Den Vorgang gibt es nicht (mehr).', 404);
  return v;
}

/**
 * Auftrag einer schon abgelegten E-Mail ändern: Dokumente im Ablageordner (wartet, übernommen, Dublette) werden wieder offen und
 * am neuen Auftrag abgelegt; in Paperless abgelegte bleiben in Paperless, ihre Verknüpfung wandert zum neuen Auftrag.
 * Liefert die Dateien, die der Browser aus dem Unterordner Eingang/ des alten Auftrags entfernen soll.
 */
export async function auftragAendern(id: number, auftragsnr: string, wer: string) {
  const v = await vorgangOffen(id);
  if (v.status === 'ignoriert') throw new BusinessError('Der Vorgang ist ignoriert.');
  const alt = v.auftragsnr as string | null;
  if (!alt) throw new BusinessError('Die E-Mail ist noch keinem Auftrag zugeordnet – bitte über „Am Auftrag ablegen“ ablegen.');
  if (alt === auftragsnr) throw new BusinessError(`Die E-Mail liegt bereits am Auftrag ${auftragsnr}.`);
  const [auftrag] = await sql`select auftragsnr from transport.auftraege where auftragsnr = ${auftragsnr}`;
  if (!auftrag) throw new BusinessError(`Auftrag ${auftragsnr} nicht gefunden.`, 404);
  const docs = await sql`
    select id::int as id, datei, status, ziel, paperless_id, ablage_name, rolle, ocr_text, inhalt is not null as vorhanden
      from transport.eing_dokumente where vorgang_id = ${id} and status = any(${AM_AUFTRAG}) order by id`;
  if (!docs.length) throw new BusinessError('An dieser E-Mail liegt noch nichts am Auftrag.');
  const paperless = docs.filter((d) => d.status === 'abgelegt' && d.paperless_id);
  // Dublette eines Paperless-Dokuments ohne Inhalt im Portal („paperlessLoeschen“): erneut ablegen geht nicht – das vorhandene
  // Paperless-Dokument wird wie bei der Ablage zusätzlich mit dem neuen Auftrag verknüpft (Feld „Auftrag“ ergänzt; die
  // Verknüpfung am alten Auftrag bleibt, wie bisher)
  const plDublette = docs.filter((d) => d.status === 'dublette' && d.ziel === 'paperless' && d.paperless_id && !d.vorhanden);
  const lokal = docs.filter((d) => !paperless.includes(d) && !plDublette.includes(d));
  const ohne = lokal.filter((d) => !d.vorhanden).map((d) => d.datei as string);
  if (ohne.length) {
    throw new BusinessError(`Der Inhalt von ${ohne.join(', ')} liegt nicht mehr im Portal – E-Mail in Outlook zurück in den Posteingang verschieben und als ungelesen markieren, dann erneut versuchen.`);
  }
  const entfernen = lokal.filter((d) => d.status === 'uebernommen').map((d) => ({ id: d.id as number, datei: d.datei as string, ablage_name: (d.ablage_name as string | null) ?? null }));
  const verknuepfen: { dok: number; id: number; titel: string; datei: string; warnungen: string[] }[] = [];
  if (plDublette.length) {
    const firma = await firmaLesen();
    for (const d of plDublette) {
      const p = await dubletteUebernehmen(firma, d.paperless_id as number, auftragsnr, d.datei as string);
      if (!p) throw new BusinessError(`„${d.datei}“ liegt nicht mehr im Portal und ist in Paperless nicht lesbar (Dokument ${d.paperless_id}, z. B. im Papierkorb) – bitte dort wiederherstellen und erneut versuchen.`);
      verknuepfen.push({ dok: d.id as number, ...p });
    }
  }
  await withChange({ userId: null, username: wer, action: 'EINGANG_AUFTRAG_AENDERN', reason: `${alt} → ${auftragsnr}` }, async (tx) => {
    for (const d of paperless) {
      await tx`update transport.auftrag_dokumente set auftragsnr = ${auftragsnr} where auftragsnr = ${alt} and doc_id = ${d.paperless_id as number}
                 and not exists (select 1 from transport.auftrag_dokumente x where x.auftragsnr = ${auftragsnr} and x.doc_id = ${d.paperless_id as number})`;
      await tx`delete from transport.auftrag_dokumente where auftragsnr = ${alt} and doc_id = ${d.paperless_id as number}`;
    }
    // „Rechnung da“ wandert mit der Rechnung: am alten Auftrag weg, am neuen bei der passenden Fahrt (Dateien ohne Paperless hakt ablegen() ab)
    await tx`delete from transport.fahrt_rechnungen where auftragsnr = ${alt} and dokument = any(${docs.map((d) => d.id as number)})`;
    for (const d of [...paperless, ...plDublette].filter((x) => x.rolle === 'rechnung')) {
      await rechnungAbhaken(tx, auftragsnr, { id: d.id as number, datei: d.datei as string, text: (d.ocr_text as string | null) ?? '' },
        { betreff: (v.betreff as string | null) ?? '', von: absender(v.von as string | null).adresse });
    }
    for (const p of verknuepfen) {
      await tx`insert into transport.auftrag_dokumente (auftragsnr, doc_id, titel, datei, erstellt_von)
               values (${auftragsnr}, ${p.id}, ${p.titel}, ${p.datei}, ${wer}) on conflict do nothing`;
      await tx`update transport.eing_dokumente set hinweis = ${[`Liegt bereits in Paperless (Dokument ${p.id}) – mit Auftrag ${auftragsnr} verknüpft.`, ...p.warnungen].join(' ')},
                      bearbeitet_am = now(), bearbeitet_von = ${wer} where id = ${p.dok}`;
    }
    if (lokal.length) {
      await tx`update transport.eing_dokumente set status = 'neu', ziel = null, ablage_name = null, hinweis = null, bearbeitet_am = now(), bearbeitet_von = ${wer}
                where id = any(${lokal.map((d) => d.id as number)})`;
    }
    await tx`update transport.eing_vorgaenge set auftragsnr = ${auftragsnr}, abgelegt_von = ${wer}, abgeschlossen_am = null where id = ${id}`;
  });
  const r = lokal.length ? await ablegen(id, auftragsnr, lokal.map((d) => d.id as number), wer) : { abgelegt: 0, wartet: 0, dubletten: 0, fehler: [] as string[] };
  const status = await abschliessen(id);
  const teile = [
    paperless.length ? `${paperless.length} Paperless-Dokument(e) umgehängt (Felder in Paperless unverändert)` : '',
    plDublette.length ? `${plDublette.length} bereits in Paperless vorhandene(s) Dokument(e) zusätzlich verknüpft` : '',
    r.wartet ? `${r.wartet} für den Ablageordner bereit` : '',
    r.dubletten ? `${r.dubletten} lagen schon am Auftrag bzw. in Paperless (Dublette)` : '',
    r.fehler.length ? `Fehler: ${r.fehler.join('; ')}` : '',
  ].filter(Boolean);
  return { status, auftragsnr, alt, entfernen, ...r, text: `Von Auftrag ${alt} an Auftrag ${auftragsnr}: ${teile.join(', ') || 'umgehängt'}.` };
}

/**
 * Ablage von Hand (Bestätigung): gewählte Dokumente am Auftrag ablegen – ohne Auswahl alle offenen. Der Rest bleibt in der
 * Prüfliste, außer mit restVerwerfen („E-Mail danach löschen“): dann werden die nicht gewählten Dateien wie beim Ignorieren
 * verworfen (Inhalt gelöscht) und die E-Mail ist erledigt – nur wenn die Ablage ohne Fehler durchlief.
 */
export async function vonHandAblegen(id: number, auftragsnr: string, dokumente: number[] | null, wer: string, restVerwerfen = false) {
  const v = await vorgangOffen(id);
  if (v.status === 'ignoriert') throw new BusinessError('Der Vorgang ist ignoriert.');
  const r = await ablegen(id, auftragsnr, dokumente, wer);
  let verworfen = 0;
  if (restVerwerfen && !r.fehler.length) {
    verworfen = (await sql`update transport.eing_dokumente set status = 'ignoriert', inhalt = null, bearbeitet_am = now(), bearbeitet_von = ${wer}
                            where vorgang_id = ${id} and status = any(${OFFEN}) returning id`).length;
    if (verworfen) {
      await abschliessen(id);
      await originaleAufraeumen();
      await speicherPruefen();
    }
  }
  const [n] = await sql`select status from transport.eing_vorgaenge where id = ${id}`;
  const teile = [
    r.abgelegt ? `${r.abgelegt} in Paperless abgelegt` : '',
    r.wartet ? `${r.wartet} warten auf die Übernahme in den Ablageordner (Unterordner Eingang/)` : '',
    r.dubletten ? `${r.dubletten} lagen schon am Auftrag bzw. in Paperless (Dublette)` : '',
    verworfen ? `${verworfen} nicht gewählte verworfen, E-Mail gelöscht` : '',
    r.fehler.length ? `Fehler: ${r.fehler.join('; ')}` : '',
  ].filter(Boolean);
  return { status: n.status as VorgangStatus, auftragsnr, ...r, verworfen, text: `Auftrag ${auftragsnr}: ${teile.join(', ') || 'nichts abgelegt'}.` };
}

// ---------------------------------------------------------------- Vormerken und gesammelte Übergabe (Reiter „Posteingang“)

/**
 * E-Mail bearbeiten, ohne abzulegen: Auftrag (und optional die Dateien) festhalten. Abgelegt wird erst mit der gesammelten
 * Übergabe (sammelUebergabe). dokumente = null: alle offenen Dateien.
 */
export async function vormerken(id: number, auftragsnr: string, dokumente: number[] | null, wer: string) {
  const v = await vorgangOffen(id);
  if (!['neu', 'pruefen', 'fehler'].includes(v.status as string)) throw new BusinessError('Nur offene E-Mails (prüfen, Fehler) lassen sich vormerken.');
  const [auftrag] = await sql`select auftragsnr from transport.auftraege where auftragsnr = ${auftragsnr}`;
  if (!auftrag) throw new BusinessError(`Auftrag ${auftragsnr} nicht gefunden.`, 404);
  if (v.auftragsnr && v.auftragsnr !== auftragsnr) {
    const [schon] = await sql`select 1 from transport.eing_dokumente where vorgang_id = ${id} and status = any(${AM_AUFTRAG}) limit 1`;
    if (schon) throw new BusinessError(`Dokumente dieser E-Mail liegen bereits am Auftrag ${v.auftragsnr} – weitere können nur dort abgelegt werden.`);
  }
  const offen = (await sql`select id::int as id from transport.eing_dokumente where vorgang_id = ${id} and status = any(${OFFEN})`).map((d) => d.id as number);
  if (!offen.length) throw new BusinessError('Diese E-Mail hat keine offenen Dateien.');
  if (dokumente && dokumente.some((d) => !offen.includes(d))) throw new BusinessError('Mindestens ein Dokument gehört nicht zu diesem Vorgang oder ist schon erledigt.');
  await sql`update transport.eing_vorgaenge set auftragsnr = ${auftragsnr}, vorgemerkt_am = now(), vorgemerkt_von = ${wer},
                   vorgemerkt_dokumente = ${dokumente ? sql.json([...new Set(dokumente)] as never) : null}, bearbeitet_von = ${wer}
             where id = ${id}`;
  return { status: 'pruefen' as VorgangStatus, auftragsnr, vorgemerkt: true, text: `Für Auftrag ${auftragsnr} vorgemerkt – abgelegt wird mit der gesammelten Übergabe.` };
}

/** Vormerkung zurücknehmen; der gewählte Auftrag bleibt als Vorschlag stehen */
export async function vormerkungAufheben(id: number, wer: string) {
  await vorgangOffen(id);
  await sql`update transport.eing_vorgaenge set vorgemerkt_am = null, vorgemerkt_von = null, vorgemerkt_dokumente = null, bearbeitet_von = ${wer} where id = ${id}`;
  return { vorgemerkt: false, text: 'Vormerkung aufgehoben.' };
}

/**
 * Gesammelte Übergabe: alle vorgemerkten E-Mails (oder nur die genannten) am vorgemerkten Auftrag ablegen – Ablageziel aus den
 * Einstellungen (Paperless bzw. Ablageordner). Jede E-Mail für sich: ein Fehler hält die übrigen nicht auf; fehlgeschlagene
 * bleiben vorgemerkt bzw. stehen unter „Fehler“.
 */
export async function sammelUebergabe(ids: number[] | null, wer: string) {
  const rows = await sql`
    select id::int as id, auftragsnr, betreff, vorgemerkt_dokumente from transport.eing_vorgaenge
     where vorgemerkt_am is not null and status in ('neu', 'pruefen', 'fehler') and auftragsnr is not null
       ${ids ? sql`and id = any(${ids})` : sql``}
     order by id limit 500`;
  const ergebnisse: { id: number; auftragsnr: string; betreff: string; ok: boolean; status: string; text: string }[] = [];
  const summe = { abgelegt: 0, wartet: 0, dubletten: 0 };
  for (const v of rows) {
    const nr = v.auftragsnr as string;
    try {
      // inzwischen erledigte Dateien (z. B. einzeln abgelegt) zählen nicht mehr mit
      const gewaehlt = Array.isArray(v.vorgemerkt_dokumente) ? (v.vorgemerkt_dokumente as number[]) : null;
      const offen = (await sql`select id::int as id from transport.eing_dokumente where vorgang_id = ${v.id} and status = any(${OFFEN})`).map((d) => d.id as number);
      const dok = gewaehlt ? gewaehlt.filter((d) => offen.includes(d)) : null;
      const r = await vonHandAblegen(v.id as number, nr, dok && dok.length ? dok : null, wer);
      summe.abgelegt += r.abgelegt; summe.wartet += r.wartet; summe.dubletten += r.dubletten;
      ergebnisse.push({ id: v.id as number, auftragsnr: nr, betreff: (v.betreff as string) ?? '', ok: !r.fehler.length, status: r.status, text: r.text });
    } catch (e) {
      ergebnisse.push({ id: v.id as number, auftragsnr: nr, betreff: (v.betreff as string) ?? '', ok: false, status: 'fehler', text: meldung(e) });
    }
  }
  const fehler = ergebnisse.filter((e) => !e.ok);
  const teile = [
    summe.abgelegt ? `${summe.abgelegt} Datei(en) in Paperless abgelegt` : '',
    summe.wartet ? `${summe.wartet} Datei(en) warten auf die Übernahme in den Ablageordner` : '',
    summe.dubletten ? `${summe.dubletten} Dublette(n)` : '',
  ].filter(Boolean);
  return {
    emails: ergebnisse.length, ...summe, fehler: fehler.length, ergebnisse,
    text: !ergebnisse.length ? 'Keine vorgemerkten E-Mails.'
      : `${ergebnisse.length - fehler.length} von ${ergebnisse.length} E-Mail(s) übergeben${teile.length ? `: ${teile.join(', ')}` : ''}.${fehler.length ? ` Fehler: ${fehler.map((f) => `${f.betreff || `Vorgang ${f.id}`} – ${f.text}`).join('; ')}` : ''}`,
  };
}

/** Vorgang ignorieren: offene Dokumente ignorieren und ihre Inhalte löschen (bereits Abgelegtes bleibt) */
export async function vorgangIgnorieren(id: number, wer: string) {
  const v = await vorgangOffen(id);
  if (v.status === 'abgelegt' || v.status === 'ignoriert') throw new BusinessError('Der Vorgang ist bereits abgeschlossen.');
  await sql`update transport.eing_dokumente set status = 'ignoriert', inhalt = null, bearbeitet_am = now(), bearbeitet_von = ${wer}
             where vorgang_id = ${id} and status = any(${OFFEN})`;
  await sql`update transport.eing_vorgaenge set bearbeitet_von = ${wer}, vorgemerkt_am = null, vorgemerkt_von = null, vorgemerkt_dokumente = null where id = ${id}`;
  const status = await abschliessen(id);
  await originaleAufraeumen();
  await speicherPruefen();
  return { status, text: status === 'ignoriert' ? 'Vorgang ignoriert.' : 'Offene Dokumente ignoriert – der Rest liegt am Auftrag.' };
}

/** Zuordnung neu berechnen (z. B. nachdem der Auftrag angelegt wurde); eindeutige Treffer werden bei Automatik abgelegt */
export async function neuBewerten(id: number, wer: string) {
  const v = await vorgangOffen(id);
  if (!['neu', 'pruefen', 'fehler'].includes(v.status as string)) throw new BusinessError('Nur offene Vorgänge (prüfen, Fehler) lassen sich neu bewerten.');
  const docs = await sql`select art, datei, ocr_text, status from transport.eing_dokumente where vorgang_id = ${id} order by id`;
  // liegen schon Dokumente am Auftrag, bleibt der Auftrag – nur die offenen werden erneut versucht
  const fest = docs.some((d) => AM_AUFTRAG.includes(d.status as DokStatus)) ? (v.auftragsnr as string | null) : null;
  if (fest) {
    const r = await ablegen(id, fest, null, wer);
    return { status: await abschliessen(id), auftragsnr: fest, punkte: null, text: `Erneut am Auftrag ${fest} abgelegt${r.fehler.length ? ` – Fehler: ${r.fehler.join('; ')}` : ''}.` };
  }
  const antwort: Treffer[] = ((v.kandidaten ?? []) as Kandidat[]).flatMap((k) => k.gruende.filter((g) => g.art === 'antwort')
    .map((g) => ({ auftragsnr: k.auftragsnr, art: 'antwort' as const, punkte: g.punkte, grund: g.grund })));
  const { kandidaten, ent } = await zuordnen({
    betreff: (v.betreff as string) ?? '', text: (v.text as string) ?? '', adresse: (v.von as string) ?? '',
    dateien: docs.filter((d) => d.art !== 'mail').map((d) => d.datei as string),
    ocr: docs.filter((d) => d.ocr_text).map((d) => ({ datei: d.datei as string, text: d.ocr_text as string })), antwort,
  });
  await sql`
    update transport.eing_vorgaenge set auftragsnr = ${ent.auftragsnr}, punkte = ${ent.punkte}, begruendung = ${sql.json(ent.begruendung as never)},
           kandidaten = ${sql.json(kandidaten as never)}, hinweis = ${ent.hinweis}, status = case when status = 'neu' then 'pruefen' else status end,
           vorgemerkt_am = null, vorgemerkt_von = null, vorgemerkt_dokumente = null
     where id = ${id}`;
  await firmierungMelden(id, false);
  return { status: 'pruefen' as VorgangStatus, auftragsnr: ent.auftragsnr, punkte: ent.punkte, text: ent.hinweis ?? 'Bitte prüfen.' };
}

/** alle offenen Vorgänge neu bewerten („Jetzt abrufen“) */
let letzterAbruf: Date | null = null;
/** Zeitpunkt der letzten Lieferung von n8n bzw. des letzten „Jetzt abrufen“ (ISO) */
export async function letzterAbrufLesen(): Promise<string | null> {
  const [r] = await sql`select max(eingang_am) as t from transport.eing_vorgaenge`;
  const t = r?.t ? new Date(r.t as string) : null;
  const neuester = [t, letzterAbruf].filter((x): x is Date => !!x).sort((a, b) => b.getTime() - a.getTime())[0];
  return neuester ? neuester.toISOString() : null;
}

export async function offeneNeuBewerten(wer: string): Promise<{ vorgaenge: number; abgelegt: number }> {
  letzterAbruf = new Date();
  // vorgemerkte E-Mails sind bearbeitet (Auftrag von Hand gewählt) – ihre Zuordnung bleibt bis zur Übergabe
  const offen = await sql`select id from transport.eing_vorgaenge where status in ('neu', 'pruefen', 'fehler') and vorgemerkt_am is null order by id limit 500`;
  let abgelegt = 0;
  for (const o of offen) {
    try {
      const r = await neuBewerten(Number(o.id), wer);
      if (r.status === 'abgelegt') abgelegt++;
    } catch { /* einzelner Vorgang: bleibt in der Prüfliste */ }
  }
  return { vorgaenge: offen.length, abgelegt };
}

/** Browser hat die Datei in den Ablageordner (Unterordner Eingang/) geschrieben → Status „übernommen“ (Inhalt je nach Aufbewahrung) */
/** ablageName: Name der Datei im Ablageordner (Unterordner Eingang/), wie ihn der Browser gemeldet hat */
export async function uebernommen(id: number, wer: string, ablageName?: string | null) {
  const [d] = await sql`select status from transport.eing_dokumente where id = ${id}`;
  if (!d) throw new BusinessError('Das Dokument gibt es nicht (mehr).', 404);
  if (d.status === 'uebernommen') {
    // „Erneut ablegen“: nur den Namen im Ordner nachführen
    if (ablageName?.trim()) await sql`update transport.eing_dokumente set ablage_name = ${ablageName.trim()} where id = ${id}`;
    return { status: 'uebernommen', text: 'Bereits übernommen.' };
  }
  if (d.status !== 'wartet') throw new BusinessError('Das Dokument wartet nicht auf die Übernahme in den Ablageordner.');
  // Inhalt bleibt für Herunterladen und „Erneut ablegen“ im Portal – dauerhaft oder „aufbewahrenTage“ (0 = sofort löschen)
  const behalten = inhaltBehalten((await workflowEinstellungen()).eingang);
  await sql`update transport.eing_dokumente set status = 'uebernommen', inhalt = ${behalten ? sql`inhalt` : null}, ablage_name = ${ablageName?.trim() || null},
              bearbeitet_am = now(), bearbeitet_von = ${wer} where id = ${id}`;
  await speicherPruefen();
  return { status: 'uebernommen', text: 'In den Ablageordner übernommen.' };
}

// ---------------------------------------------------------------- Speicher

/**
 * Belegung: bytes/dateien = noch nicht übernommene Inhalte (davon hängt die Warnung ab); aufbewahrt* = übernommene, die für
 * „Erneut ablegen“ noch im Portal liegen (werden nach aufbewahrenTage gelöscht).
 */
export interface SpeicherStand {
  bytes: number; dateien: number; warnungMb: number; warnung: boolean; aufbewahrtBytes: number; aufbewahrtDateien: number; aufbewahrenTage: number; aufbewahrenDauerhaft: boolean;
  /** davon (aufbewahrt*) liegen auch in Paperless – mit „paperlessLoeschen“ werden sie im Portal gelöscht */
  paperlessBytes: number; paperlessDateien: number; paperlessLoeschen: boolean;
  /** Originale aufgeteilter PDFs, die noch im Portal liegen (zählen weder zu bytes noch zu aufbewahrt*) */
  originalBytes: number; originalDateien: number;
}
export async function speicherStand(): Promise<SpeicherStand> {
  const erledigt = [...ZUGEORDNET_ERLEDIGT];
  const [r] = await sql`
    select coalesce(sum(groesse) filter (where status <> all(${erledigt}) and rolle is distinct from 'original'), 0)::bigint as bytes,
           (count(*) filter (where status <> all(${erledigt}) and rolle is distinct from 'original'))::int as dateien,
           coalesce(sum(groesse) filter (where status = any(${erledigt})), 0)::bigint as abytes, (count(*) filter (where status = any(${erledigt})))::int as adateien,
           coalesce(sum(groesse) filter (where ${inPaperlessSql()}), 0)::bigint as pbytes, (count(*) filter (where ${inPaperlessSql()}))::int as pdateien,
           coalesce(sum(groesse) filter (where rolle = 'original'), 0)::bigint as obytes, (count(*) filter (where rolle = 'original'))::int as odateien
      from transport.eing_dokumente where inhalt is not null`;
  const e = (await workflowEinstellungen()).eingang;
  const warnungMb = e.speicherWarnungMb;
  const bytes = Number(r.bytes);
  return {
    bytes, dateien: Number(r.dateien), warnungMb, warnung: speicherWarnung(bytes, warnungMb),
    aufbewahrtBytes: Number(r.abytes), aufbewahrtDateien: Number(r.adateien), aufbewahrenTage: e.aufbewahrenTage, aufbewahrenDauerhaft: e.aufbewahrenDauerhaft,
    paperlessBytes: Number(r.pbytes), paperlessDateien: Number(r.pdateien), paperlessLoeschen: e.paperlessLoeschen,
    originalBytes: Number(r.obytes), originalDateien: Number(r.odateien),
  };
}

/** Hinweis im Arbeitsvorrat, solange noch nicht übernommene Dateien mehr als die Grenze belegen */
async function speicherPruefen(): Promise<void> {
  try { await aufbewahrungAufraeumen(); } catch { /* Aufräumen holt der nächste Lauf nach */ }
  try {
    const s = await speicherStand();
    if (!s.warnung) return await hinweisBeheben('transport', 'EINGANG_SPEICHER');
    const mb = (s.bytes / 1024 / 1024).toFixed(0);
    await hinweisMelden(HINWEIS_DB, {
      modul: 'transport', quelle: 'EINGANG_SPEICHER', objekt: '', bereich: 'Posteingang', recht: 'transport.eingang:display',
      art: 'Posteingang: Speicher', titel: `${s.dateien} Dateien (${mb} MB) noch nicht übernommen`, state: 'Critical', icon: 'message-warning',
      text: `Mehr als ${s.warnungMb} MB: Aufträge mit verbundenem Ablageordner öffnen, damit die Dateien übernommen werden.`, pfad: '/transport/posteingang',
    });
  } catch { /* der Hinweis ist eine Zugabe – die Verarbeitung darf daran nicht scheitern */ }
}

/** höchstens so viele Dokumente je Durchgang in Paperless prüfen */
const PAPERLESS_JE_LAUF = 200;
/** nach einem Durchgang mit unbestätigten Dokumenten so lange warten (der Lauf hängt an jeder E-Mail und jeder Ablage) */
const PAPERLESS_PAUSE_MS = 15 * 60_000;
let paperlessWieder = 0;

/**
 * Inhalte zugeordneter, erledigter Dateien nach Ablauf der Aufbewahrung löschen – nie bei dauerhafter Aufbewahrung. Unabhängig
 * davon mit „paperlessLoeschen“: Inhalte, deren Dokument Paperless bestätigt (paperlessAufraeumen).
 */
export async function aufbewahrungAufraeumen(): Promise<number> {
  const e = (await workflowEinstellungen()).eingang;
  let n = 0;
  if (e.paperlessLoeschen && Date.now() >= paperlessWieder) {
    try {
      const r = await paperlessAufraeumen();
      n += r.geloescht;
      // Unbestätigte (Papierkorb, Paperless nicht erreichbar) nicht bei jeder E-Mail erneut abfragen
      if (r.offen) paperlessWieder = Date.now() + PAPERLESS_PAUSE_MS;
    } catch { paperlessWieder = Date.now() + PAPERLESS_PAUSE_MS; /* Paperless nicht eingerichtet: später erneut */ }
  }
  n += await abgelaufeneLoeschen(e);
  // auch ohne neuen Paperless-Durchgang: Teile werden schon bei der Ablage gelöscht – dann ist das Original fällig
  if (originaleFaellig(e)) await originaleAufraeumen();
  return n;
}

/** Aufbewahrung nach Tagen: erledigte Inhalte nach Ablauf löschen (nie bei dauerhafter Aufbewahrung) */
async function abgelaufeneLoeschen(e: Aufbewahrung): Promise<number> {
  const tage = loeschenNachTagen(e);
  if (tage === null) return 0;
  const r = await sql`update transport.eing_dokumente set inhalt = null
                        where status = any(${[...ZUGEORDNET_ERLEDIGT]}) and inhalt is not null and bearbeitet_am < now() - make_interval(days => ${tage})`;
  return r.count;
}

/** Können Teile ihren Inhalt durch die Aufbewahrung verlieren (Frist oder „paperlessLoeschen“)? Dann sind verwaiste Originale mit aufzuräumen. */
const originaleFaellig = (e: Aufbewahrung): boolean => !!e.paperlessLoeschen || loeschenNachTagen(e) !== null;

/**
 * Bestand: Inhalte im Portal löschen, deren Dokument in Paperless liegt. Gelöscht wird erst, nachdem Paperless das Dokument
 * bestätigt hat (GET auf das Dokument) – liegt es dort im Papierkorb, gibt es die Nummer nicht mehr oder antwortet Paperless
 * nicht, bleibt der Inhalt im Portal. offen = Dateien, die deshalb (noch) nicht gelöscht wurden.
 */
export async function paperlessAufraeumen(): Promise<{ geloescht: number; offen: number }> {
  let geloescht = 0;
  let offen = 0;
  let nach = 0;
  for (;;) {
    const kandidaten = await sql`
      select id::int as id, status, ziel, paperless_id from transport.eing_dokumente
       where inhalt is not null and ${inPaperlessSql()} and id > ${nach} order by id limit ${PAPERLESS_JE_LAUF}`;
    if (!kandidaten.length) break;
    nach = kandidaten[kandidaten.length - 1].id as number;
    const pl = paperlessFirma(await firmaLesen());
    const bestaetigt = new Set<number>();
    const fehlt = new Set<number>();
    let abbruch = false;
    try {
      for (const d of kandidaten) {
        const nr = Number(d.paperless_id);
        if (bestaetigt.has(nr) || fehlt.has(nr)) continue;
        (await pl.existiert(nr) ? bestaetigt : fehlt).add(nr);
      }
    } catch { abbruch = true; /* nicht erreichbar: was bis hierher bestätigt ist, darf weg – der Rest beim nächsten Lauf */ }
    const ids = paperlessLoeschbar(kandidaten as unknown as { id: number; status: string; ziel: string | null; paperless_id: number | null }[], bestaetigt);
    // Bedingung wiederholen: zwischen Lesen und Löschen kann ein Dokument umgehängt worden sein
    const r = ids.length ? await sql`update transport.eing_dokumente set inhalt = null where id = any(${ids}) and inhalt is not null and ${inPaperlessSql()}` : { count: 0 };
    geloescht += r.count;
    offen += kandidaten.length - r.count;
    if (abbruch || kandidaten.length < PAPERLESS_JE_LAUF) break;
  }
  return { geloescht, offen };
}

/** „Jetzt aufräumen“ (Einstellungen, nach dem Sichern): Paperless-Bestand sofort prüfen, ohne Pause; dazu die übliche Aufbewahrung */
export async function jetztAufraeumen(): Promise<{ geloescht: number; originale: number; offen: number; text: string }> {
  const e = (await workflowEinstellungen()).eingang;
  let pl = { geloescht: 0, offen: 0 };
  if (e.paperlessLoeschen) {
    pl = await paperlessAufraeumen();
    paperlessWieder = pl.offen ? Date.now() + PAPERLESS_PAUSE_MS : 0;
  }
  const rest = await abgelaufeneLoeschen(e);
  // Originale aufgeteilter PDFs, deren Teile jetzt alle nicht mehr im Portal liegen
  const originale = originaleFaellig(e) ? await originaleAufraeumen() : 0;
  const geloescht = pl.geloescht + rest + originale;
  const davon = [
    pl.geloescht ? `${pl.geloescht} liegen in Paperless und werden bei Bedarf von dort geladen` : '',
    originale ? `${originale} Original(e) aufgeteilter PDFs, deren Teile nicht mehr im Portal liegen` : '',
  ].filter(Boolean);
  const text = [
    geloescht ? `${geloescht} Datei(en) im Portal gelöscht${davon.length ? ` – davon: ${davon.join('; ')}` : ''}.` : 'Nichts zu löschen.',
    pl.offen ? `${pl.offen} Datei(en) bleiben im Portal: Paperless hat das Dokument nicht bestätigt (Papierkorb, gelöscht oder nicht erreichbar).` : '',
  ].filter(Boolean).join(' ');
  return { geloescht, originale, offen: pl.offen, text };
}

// ---------------------------------------------------------------- „Jetzt abrufen“ (n8n)

/** n8n-Workflow „Euroflex Maileingang“ sofort starten; null = Anbindung nicht eingerichtet */
export async function abrufAnstossen(quelle: string): Promise<string | null> {
  const v = await verbindungLesen(V_MAILEINGANG);
  if (!eingerichtet(v)) return null;
  let res: Response;
  try {
    res = await fetch(v.url, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeader(v) },
      body: JSON.stringify({ quelle, anwendung: ANWENDUNG }), signal: AbortSignal.timeout(30_000),
    });
  } catch (e) {
    throw new BusinessError(`n8n nicht erreichbar: ${meldung(e)}`, 502);
  }
  const text = await res.text();
  if (res.status === 401 || res.status === 403) {
    throw new BusinessError('n8n hat den Webhook-Schlüssel abgelehnt (Administration → Schnittstellen → Euroflex Maileingang jetzt abrufen).', 502);
  }
  if (res.status === 404) throw new BusinessError('Webhook nicht gefunden – ist der Workflow „Euroflex Maileingang“ aktiv und die URL (Production-URL, nicht /webhook-test/) richtig?', 502);
  if (!res.ok) throw new BusinessError(`n8n: HTTP ${res.status}: ${text.replace(/\s+/g, ' ').slice(0, 200)}`, 502);
  return 'n8n ruft das Postfach jetzt ab; neue E-Mails erscheinen in wenigen Minuten.';
}
