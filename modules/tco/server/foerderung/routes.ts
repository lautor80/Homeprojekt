import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, change, requireAuth } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { DocxFehler, docxFuellen, platzhalterFinden } from '../../../../server/src/lib/docxvorlage.js';
import { kontextAblegen } from '../../../../server/src/lib/paperless-mapping.js';
import { DB, paperless, plAktiv, vereinLesen } from '../verein.js';
import { heute } from '../format.js';
import { K } from '../paperless-kontexte.js';
import { betragOpt } from '../haushalt/routes.js';
import { P_PROJ } from '../projekte/routes.js';
import {
  FOE_STATUS, FOE_STATUS_TEXT, foerderungenLesen, foerderungLoeschen, foerderungSichern, stelleLoeschen, stellenLesen, stelleSichern,
  TEXTE, texteLesen, texteSichern, VORZEITIG, VORZEITIG_TEXT, type TextKey,
} from './logik.js';
import { ART_TEXT, foerderWerte, pruefliste, TB_VORLAGEN, tbVorlage, vorlageDatei, vorlagenLesen, type FoerderWerte, type Vorlage } from './daten.js';
import { luecke, PLATZHALTER } from './platzhalter.js';
import { briefBauen, KOPF_PLATZHALTER, platzhalterIn } from './brief.js';
import { briefPdf } from './pdf.js';
import { briefDocx } from './docx.js';
import { bausteineLesen, bausteineSichern, bausteineZuruecksetzen, BETREFF, STANDARD, TB_ART_TEXT, TB_ARTEN, tbArtAus, type TbArt } from './textbausteine.js';

/**
 * Förderung von Projekten (docs/tco/foerderung.md). Rechte wie die App Projekte: ansehen mit tco.projekte:display,
 * Förderungen, Textbausteine, Schreiben, Förderstellen und Vorlagen pflegen mit tco.projekte:edit.
 */
const wer = (req: FastifyRequest) => ({ name: req.user?.displayName || req.user?.username || 'unbekannt', userId: req.user?.id ?? null });
const pId = z.object({ id: z.coerce.number().int().positive() });
const pF = z.object({ id: z.coerce.number().int().positive(), fid: z.coerce.number().int().positive() });
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT').nullish().or(z.literal('').transform(() => null));
const text = (max: number) => z.string().max(max).nullish();
const betrag = betragOpt.refine((v) => v == null || v >= 0, 'Bitte keine negativen Beträge');
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const PDF = 'application/pdf';
const sauber = (s: string) => s.replace(/[^\wäöüÄÖÜß .,()-]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 120);

const foerderungSchema = z.object({
  stelle_id: z.coerce.number().int().positive('Bitte eine Förderstelle wählen'), programm: text(200), aktenzeichen: text(100), status: z.enum(FOE_STATUS),
  beantragt: betrag, bewilligt: betrag, ausgezahlt: betrag, beantragt_am: datum, bescheid_am: datum,
  vorzeitig: z.enum(VORZEITIG).default('NEIN'), vorzeitig_am: datum, vergabe_geplant: text(100), frist_nachweis: datum, nachweis_am: datum, ausgezahlt_am: datum,
  unterzeichner_adrnr: z.string().trim().max(20).nullish(), antwort_privat: z.boolean().default(false), helfer_namen: z.boolean().default(true),
  brutto: z.boolean().default(false), zuschuss_position: z.boolean().default(true), notiz: text(4000),
});
const stelleSchema = z.object({
  name: z.string().trim().min(1, 'Bitte den Namen angeben').max(200), abteilung: text(200), anrede: z.enum(['', 'HERR', 'FRAU']).default(''),
  ansprechpartner: text(120), strasse: text(120), plz_ort: text(120), email: text(200), telefon: text(60), notiz: text(2000), aktiv: z.boolean().default(true),
});
const schreibenSchema = z.object({
  vorlage: z.string().min(1).max(20), datum, anlagen: z.array(z.string().max(300)).max(50).nullish(),
  /** nur bei Schreiben aus den Textbausteinen: PDF (führend) oder Word im TCO-Layout; vorschau = PDF ansehen, nichts festhalten */
  format: z.enum(['PDF', 'WORD']).default('PDF'), vorschau: z.boolean().default(false),
});
const bausteinSchema = z.object({
  schluessel: z.string().trim().min(1).max(40).regex(/^[a-z0-9_]+$/, 'Schlüssel nur aus Kleinbuchstaben, Ziffern und _'), ueberschrift: z.string().max(200).default(''),
  text: z.string().max(20_000).default(''), neue_seite: z.boolean().default(false), aktiv: z.boolean().default(true),
});
const tbWahl = z.object({ art: z.enum(TB_ARTEN), stelle_id: z.coerce.number().int().positive().nullish() });

/** Brief aus den Textbausteinen für eine Förderung */
async function briefFuer(art: TbArt, v: Vorlage, x: FoerderWerte, projekt: string) {
  const { bausteine, quelle } = await bausteineLesen(DB, art, x.f.stelle_id);
  const brief = briefBauen({ titel: `${ART_TEXT[v.art]} ${projekt} – ${x.f.stelle.split(',')[0]}`, art: ART_TEXT[v.art], bausteine, werte: x.werte, formatiert: x.formatiert });
  return { brief, bausteine, quelle };
}

/** Inhalt einer Data-URL oder Base64 */
const datei = (s: string) => Buffer.from(s.replace(/^data:[^,]*,/, ''), 'base64');

export async function foerderungRoutes(app: FastifyInstance) {
  const lesen = { preHandler: requireAuth(P_PROJ.display) };
  const planen = { preHandler: requireAuth(P_PROJ.edit) };

  // ---------------------------------------------------------------- Reiter „Förderung“ im Projekt
  app.get('/projekte/:id/foerderung', lesen, async (req) => {
    const { id } = pId.parse(req.params);
    return {
      foerderungen: await foerderungenLesen(DB, id), texte: await texteLesen(DB, id), texte_titel: TEXTE,
      stellen: (await stellenLesen(DB)).filter((s) => s.aktiv || false), vorlagen: [...TB_VORLAGEN, ...(await vorlagenLesen(DB)).filter((v) => v.aktiv)],
      status: FOE_STATUS_TEXT, vorzeitig: VORZEITIG_TEXT, pflege: can(req, P_PROJ.edit), paperless: plAktiv(await vereinLesen()),
    };
  });

  app.post('/projekte/:id/foerderung', planen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = foerderungSchema.parse(req.body);
    const fid = await change(req, (tx) => foerderungSichern(tx, id, null, b, wer(req), can(req, P_PROJ.approve)), { action: 'FOERDERUNG' });
    return { id: fid, text: 'Förderung angelegt.' };
  });

  app.put('/projekte/:id/foerderung/:fid', planen, async (req) => {
    const { id, fid } = pF.parse(req.params);
    const b = foerderungSchema.parse(req.body);
    await change(req, (tx) => foerderungSichern(tx, id, fid, b, wer(req), can(req, P_PROJ.approve)), { action: 'FOERDERUNG' });
    return { id: fid, text: 'Förderung gesichert.' };
  });

  app.post('/projekte/:id/foerderung/:fid/loeschen', planen, async (req) => {
    const { id, fid } = pF.parse(req.params);
    await change(req, (tx) => foerderungLoeschen(tx, id, fid, can(req, P_PROJ.approve)), { action: 'FOERDERUNG' });
    return { text: 'Förderung gelöscht.' };
  });

  app.put('/projekte/:id/foerdertexte', planen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object(Object.fromEntries(Object.keys(TEXTE).map((k) => [k, z.string().max(20_000).optional()])) as Record<TextKey, z.ZodOptional<z.ZodString>>).parse(req.body);
    await change(req, (tx) => texteSichern(tx, id, b), { action: 'FOERDERUNG' });
    return { texte: await texteLesen(DB, id), text: 'Textbausteine gesichert.' };
  });

  // ---------------------------------------------------------------- Schreiben: Prüfliste, PDF und Word-Datei
  /** Was ist vorbelegt, was fehlt – für die gewählte Vorlage; dazu der Vorschlag für die Anlagen und die Vereinsunterlagen zur Auswahl */
  app.post('/projekte/:id/foerderung/:fid/vorbereiten', planen, async (req) => {
    const { id, fid } = pF.parse(req.params);
    const b = schreibenSchema.parse(req.body);
    const x = await foerderWerte(DB, id, fid, { datum: b.datum, anlagen: b.anlagen });
    const bekannt = new Set(PLATZHALTER.map((p) => p.name));
    const tb = tbVorlage(b.vorlage);
    let v: Vorlage, ph: string[], quelle: string | null = null;
    if (tb) {
      const r = await bausteineLesen(DB, tbArtAus(b.vorlage)!, x.f.stelle_id);
      v = tb; quelle = r.quelle;
      ph = [...KOPF_PLATZHALTER, ...platzhalterIn(r.bausteine).filter((n) => !KOPF_PLATZHALTER.includes(n) && n !== 'unterschrift')];
    } else {
      const r = await vorlageDatei(DB, b.vorlage);
      v = r.v; ph = platzhalterFinden(r.datei);
    }
    return {
      vorlage: v, titel: `${ART_TEXT[v.art]} ${x.f.stelle.split(',')[0]}`, anlagen: x.anlagen, hinweise: x.hinweise, unterlagen: x.unterlagen, quelle,
      pruefliste: pruefliste(ph, x.werte), unbekannt: ph.filter((n) => !bekannt.has(n)),
    };
  });

  /**
   * Schreiben erstellen (Base64) und im Verlauf der Förderung festhalten. Aus den Textbausteinen: PDF im TCO-Layout
   * (führend; wird gleich in Paperless abgelegt, wenn Paperless eingerichtet ist) oder Word im selben Layout;
   * vorschau = PDF nur ansehen. Aus einer eigenen Word-Vorlage: die gefüllte Word-Datei.
   */
  app.post('/projekte/:id/foerderung/:fid/schreiben', { ...planen, bodyLimit: 2 * 1024 * 1024 }, async (req) => {
    const { id, fid } = pF.parse(req.params);
    const b = schreibenSchema.parse(req.body);
    const x = await foerderWerte(DB, id, fid, { datum: b.datum, anlagen: b.anlagen });
    const { f } = x;
    const [p] = await DB`select bezeichnung, projektnr from tco.hh_projekt where id = ${id}`;
    const tb = tbVorlage(b.vorlage);
    const stellen = (n: number) => `${n} Stelle${n === 1 ? '' : 'n'} gelb markiert zum Ergänzen`;
    const festhalten = (v: Vorlage, titel: string, format: 'PDF' | 'WORD') => change(req, async (tx) => {
      const [r] = await tx`insert into tco.foe_schreiben (foerderung_id, vorlage, titel, art, datum, erstellt_von, format)
                           values (${fid}, ${v.key}, ${titel}, ${v.art}, ${b.datum || heute()}, ${wer(req).name}, ${format}) returning id`;
      return Number(r.id);
    }, { action: 'FOERDERUNG' });

    if (tb) {
      const vn = await vereinLesen();
      const { brief } = await briefFuer(tbArtAus(b.vorlage)!, tb, x, p.bezeichnung as string);
      const luecken = brief.fehlend.length + brief.unbekannt.length;
      if (b.format === 'WORD' && !b.vorschau) {
        await festhalten(tb, brief.titel, 'WORD');
        return {
          name: `${sauber(brief.titel)}.docx`, datei: briefDocx(vn, brief).toString('base64'), mime: DOCX, fehlend: brief.fehlend, unbekannt: brief.unbekannt,
          text: luecken ? `Word-Datei erstellt – ${stellen(luecken)}.` : 'Word-Datei erstellt.',
        };
      }
      const pdf = await briefPdf(vn, brief, { entwurf: b.vorschau });
      const antwort = { name: `${sauber(brief.titel)}.pdf`, datei: pdf.toString('base64'), mime: PDF, fehlend: brief.fehlend, unbekannt: brief.unbekannt };
      if (b.vorschau) return { ...antwort, text: '' };
      const sid = await festhalten(tb, brief.titel, 'PDF');
      let ablage = '';
      const warnungen: string[] = [];
      if (plAktiv(vn)) {
        // gleich ablegen: Das PDF ist die führende Fassung; die unterschriebene kommt später als neue Version dazu
        try {
          const werte = { titel: brief.titel, projekt: p.bezeichnung, projektnr: p.projektnr ?? '', foerderstelle: f.stelle.split(',')[0], art: ART_TEXT[tb.art],
            aktenzeichen: f.aktenzeichen ?? '', datum: b.datum || heute(), verein: vn.name, heute: heute(), benutzer: wer(req).name };
          const r = await kontextAblegen(paperless(vn), K.foerderung, 'tco', werte, pdf, antwort.name, { benutzer: wer(req).name, mime: PDF });
          warnungen.push(...r.warnungen);
          if (r.id) {
            await change(req, (tx) => tx`update tco.foe_schreiben set paperless_id = ${r.id}, abgelegt_am = now(), abgelegt_von = ${wer(req).name} where id = ${sid}`, { action: 'FOERDERUNG' });
            ablage = ` In Paperless abgelegt (DOKID ${String(r.id).padStart(6, '0')}).`;
          } else ablage = ' Paperless verarbeitet das Dokument noch – die DOKID fehlt, bitte die Fassung später im Reiter ablegen.';
        } catch (e) { warnungen.push(`Ablage in Paperless fehlgeschlagen: ${(e as Error).message} – das Schreiben lässt sich im Reiter „Förderung“ nachträglich ablegen.`); }
      }
      return { ...antwort, warnungen, text: `${luecken ? `PDF erstellt – ${stellen(luecken)}.` : 'PDF erstellt.'}${ablage}` };
    }

    const { v, datei: vorlage } = await vorlageDatei(DB, b.vorlage);
    let r;
    try { r = docxFuellen(vorlage, x.werte, { luecke }); } catch (e) { if (e instanceof DocxFehler) throw new BusinessError(e.message); throw e; }
    const titel = `${ART_TEXT[v.art]} ${p.bezeichnung} – ${f.stelle.split(',')[0]}`;
    await festhalten(v, titel, 'WORD');
    return {
      name: `${sauber(titel)}.docx`, datei: r.docx.toString('base64'), mime: DOCX, fehlend: r.fehlend, unbekannt: r.unbekannt,
      text: r.fehlend.length ? `Word-Datei erstellt – ${stellen(r.fehlend.length)}.` : 'Word-Datei erstellt.',
    };
  });

  /** fertige (unterschriebene) Fassung eines Schreibens in Paperless ablegen */
  app.post('/projekte/:id/foerderung/schreiben/:sid/ablegen', planen, async (req) => {
    const { id, sid } = z.object({ id: z.coerce.number().int().positive(), sid: z.coerce.number().int().positive() }).parse(req.params);
    const b = z.object({ name: z.string().min(1).max(200), data: z.string().min(1) }).parse(req.body);
    const v = await vereinLesen();
    if (!plAktiv(v)) throw new BusinessError('Paperless ist nicht eingerichtet (Administration → Schnittstellen).');
    const [s] = await DB`select s.*, s.datum::text as tag, f.aktenzeichen, st.name as stelle, p.bezeichnung, p.projektnr
                           from tco.foe_schreiben s join tco.foe_foerderung f on f.id = s.foerderung_id join tco.foe_stellen st on st.id = f.stelle_id
                           join tco.hh_projekt p on p.id = f.projekt_id where s.id = ${sid} and f.projekt_id = ${id}`;
    if (!s) throw new BusinessError('Das Schreiben gibt es nicht (mehr).', 404);
    const inhalt = datei(b.data);
    if (inhalt.length > 30 * 1024 * 1024) throw new BusinessError('Die Datei ist größer als 30 MB.');
    const werte = { titel: s.titel, projekt: s.bezeichnung, projektnr: s.projektnr ?? '', foerderstelle: s.stelle, art: ART_TEXT[s.art as keyof typeof ART_TEXT] ?? s.art,
      aktenzeichen: s.aktenzeichen ?? '', datum: s.tag, verein: v.name, heute: heute(), benutzer: wer(req).name };
    const pl = paperless(v);
    // schon abgelegt (z. B. das erstellte PDF): Die unterschriebene Fassung wird eine neue Version desselben Dokuments
    if (s.paperless_id && await pl.existiert(Number(s.paperless_id))) {
      await pl.uploadVersion(Number(s.paperless_id), inhalt, b.name, `unterschriebene Fassung (${wer(req).name})`);
      await change(req, (tx) => tx`update tco.foe_schreiben set abgelegt_am = now(), abgelegt_von = ${wer(req).name} where id = ${sid}`, { action: 'FOERDERUNG' });
      return { text: `„${s.titel}“ als neue Version in Paperless abgelegt (DOKID ${String(s.paperless_id).padStart(6, '0')}).`, warnungen: [] };
    }
    const r = await kontextAblegen(pl, K.foerderung, 'tco', werte, inhalt, b.name, { benutzer: wer(req).name });
    if (!r.id) throw new BusinessError('Hochgeladen, die DOKID ist aber noch nicht verfügbar – bitte in einer Minute nachsehen.');
    await change(req, (tx) => tx`update tco.foe_schreiben set paperless_id = ${r.id}, abgelegt_am = now(), abgelegt_von = ${wer(req).name} where id = ${sid}`, { action: 'FOERDERUNG' });
    return { text: `„${s.titel}“ in Paperless abgelegt (DOKID ${String(r.id).padStart(6, '0')}).`, warnungen: r.warnungen };
  });

  // ---------------------------------------------------------------- Einstellungen: Förderstellen und Vorlagen
  app.get('/foerderung/stellen', lesen, async () => ({ stellen: await stellenLesen(DB) }));
  app.post('/foerderung/stellen', planen, async (req) => {
    const b = stelleSchema.parse(req.body);
    const id = await change(req, (tx) => stelleSichern(tx, null, b, wer(req).name), { action: 'FOE_STELLE' });
    return { id, text: `Förderstelle „${b.name}“ angelegt.` };
  });
  app.put('/foerderung/stellen/:id', planen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = stelleSchema.parse(req.body);
    await change(req, (tx) => stelleSichern(tx, id, b, wer(req).name), { action: 'FOE_STELLE' });
    return { id, text: `Förderstelle „${b.name}“ gesichert.` };
  });
  app.post('/foerderung/stellen/:id/loeschen', planen, async (req) => {
    const { id } = pId.parse(req.params);
    const name = await change(req, (tx) => stelleLoeschen(tx, id), { action: 'FOE_STELLE' });
    return { text: `Förderstelle „${name}“ gelöscht.` };
  });

  // ---------------------------------------------------------------- Einstellungen: Texte der Schreiben (Textbausteine)
  /** Satz für Art und Förderstelle; ohne eigenen Satz der, der gilt (quelle sagt, woher er kommt) */
  app.get('/foerderung/textbausteine', lesen, async (req) => {
    const q = tbWahl.parse(req.query);
    const { bausteine, quelle } = await bausteineLesen(DB, q.art, q.stelle_id ?? null);
    const bekannt = new Set(PLATZHALTER.map((p) => p.name));
    return {
      art: q.art, stelle_id: q.stelle_id ?? null, bausteine, quelle, eigen: quelle === (q.stelle_id ? 'STELLE' : 'ALLE'), arten: TB_ART_TEXT, betreff: BETREFF,
      standard: STANDARD[q.art].map((x) => x.schluessel), platzhalter: PLATZHALTER, unbekannt: platzhalterIn(bausteine).filter((n) => !bekannt.has(n)), pflege: can(req, P_PROJ.edit),
    };
  });
  app.put('/foerderung/textbausteine', planen, async (req) => {
    const b = tbWahl.extend({ bausteine: z.array(bausteinSchema).min(1).max(40) }).parse(req.body);
    await change(req, (tx) => bausteineSichern(tx, b.art, b.stelle_id ?? null, b.bausteine, wer(req).name), { action: 'FOE_TEXT' });
    const bekannt = new Set(PLATZHALTER.map((p) => p.name));
    const unbekannt = platzhalterIn(b.bausteine).filter((n) => !bekannt.has(n));
    return { text: unbekannt.length ? `Texte gesichert – unbekannte Platzhalter: ${unbekannt.join(', ')}.` : 'Texte gesichert.', unbekannt };
  });
  app.post('/foerderung/textbausteine/zuruecksetzen', planen, async (req) => {
    const b = tbWahl.parse(req.body);
    const n = await change(req, (tx) => bausteineZuruecksetzen(tx, b.art, b.stelle_id ?? null), { action: 'FOE_TEXT' });
    return { text: n ? (b.stelle_id ? 'Eigene Texte dieser Förderstelle verworfen – es gelten wieder die Texte für alle Förderstellen.' : 'Texte auf die mitgelieferte Fassung zurückgesetzt.') : 'Es gab keine eigenen Texte.' };
  });

  app.get('/foerderung/vorlagen', lesen, async () => {
    const vorlagen = await vorlagenLesen(DB);
    const bekannt = new Set(PLATZHALTER.map((p) => p.name));
    for (const v of vorlagen) {
      try {
        const ph = platzhalterFinden((await vorlageDatei(DB, v.key)).datei);
        v.platzhalter = ph; v.unbekannt = ph.filter((n) => !bekannt.has(n));
      } catch { v.platzhalter = []; v.unbekannt = ['(Datei nicht lesbar)']; }
    }
    return { vorlagen, platzhalter: PLATZHALTER, arten: ART_TEXT };
  });

  /** Vorlage herunterladen – auch die mitgelieferten, als Ausgangspunkt für eigene */
  app.get('/foerderung/vorlagen/:key/datei', lesen, async (req) => {
    const { key } = z.object({ key: z.string().max(20) }).parse(req.params);
    const { v, datei: d } = await vorlageDatei(DB, key);
    return { name: v.mitgeliefert ? `${sauber(v.name)}.docx` : v.dateiname, datei: d.toString('base64'), mime: DOCX };
  });

  app.post('/foerderung/vorlagen', planen, async (req) => {
    const b = z.object({
      name: z.string().trim().min(1, 'Bitte die Vorlage benennen').max(200), art: z.enum(['ANTRAG', 'NACHWEIS', 'FREI']),
      stelle_id: z.coerce.number().int().positive().nullish(), dateiname: z.string().min(1).max(200), data: z.string().min(1),
    }).parse(req.body);
    if (!/\.docx$/i.test(b.dateiname)) throw new BusinessError('Bitte eine Word-Datei im Format .docx hochladen (kein .doc, kein PDF).');
    const inhalt = datei(b.data);
    if (inhalt.length > 10 * 1024 * 1024) throw new BusinessError('Die Vorlage ist größer als 10 MB.');
    let ph: string[];
    try { ph = platzhalterFinden(inhalt); } catch (e) { if (e instanceof DocxFehler) throw new BusinessError(e.message); throw e; }
    if (!ph.length) throw new BusinessError('In der Vorlage steht kein Platzhalter. Bitte an die Stellen mit Portaldaten z. B. {{verein.name}} schreiben (Liste in der Hilfe).');
    const [r] = await change(req, (tx) => tx`insert into tco.foe_vorlagen (name, art, stelle_id, dateiname, datei, hochgeladen_von)
                                             values (${b.name}, ${b.art}, ${b.stelle_id ?? null}, ${b.dateiname}, ${inhalt}, ${wer(req).name}) returning id`, { action: 'FOE_VORLAGE' });
    const bekannt = new Set(PLATZHALTER.map((p) => p.name));
    const unbekannt = ph.filter((n) => !bekannt.has(n));
    return {
      id: Number(r.id), platzhalter: ph, unbekannt,
      text: unbekannt.length ? `Vorlage gesichert – ${ph.length - unbekannt.length} Platzhalter erkannt, ${unbekannt.length} unbekannt: ${unbekannt.join(', ')}.` : `Vorlage gesichert – ${ph.length} Platzhalter erkannt.`,
    };
  });

  app.put('/foerderung/vorlagen/:id', planen, async (req) => {
    const { id } = pId.parse(req.params);
    const b = z.object({ name: z.string().trim().min(1).max(200), art: z.enum(['ANTRAG', 'NACHWEIS', 'FREI']), stelle_id: z.coerce.number().int().positive().nullish(), aktiv: z.boolean() }).parse(req.body);
    const [r] = await change(req, (tx) => tx`update tco.foe_vorlagen set name = ${b.name}, art = ${b.art}, stelle_id = ${b.stelle_id ?? null}, aktiv = ${b.aktiv} where id = ${id} returning id`, { action: 'FOE_VORLAGE' });
    if (!r) throw new BusinessError('Die Vorlage gibt es nicht (mehr).', 404);
    return { text: 'Vorlage gesichert.' };
  });

  app.post('/foerderung/vorlagen/:id/loeschen', planen, async (req) => {
    const { id } = pId.parse(req.params);
    const [r] = await change(req, (tx) => tx`delete from tco.foe_vorlagen where id = ${id} returning name`, { action: 'FOE_VORLAGE' });
    if (!r) throw new BusinessError('Die Vorlage gibt es nicht (mehr).', 404);
    return { text: `Vorlage „${r.name}“ gelöscht.` };
  });
}

