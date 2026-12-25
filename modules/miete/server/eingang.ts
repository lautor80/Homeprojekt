import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { FastifyRequest } from 'fastify';
import type { ServerModule } from '../../../server/src/module.js';
import { sql } from '../../../server/src/db.js';
import { change, requireAuth } from '../../../server/src/auth.js';
import { BusinessError } from '../../../server/src/errors.js';
import { heute as tagHeute } from '../../../server/src/datum.js';
import { eRechnungAusDatei, eRechnungPdf, eRechnungText } from '../../../server/src/lib/erechnung.js';
import { kontextAblegen } from '../../../server/src/lib/paperless-mapping.js';
import { bildart, bildText, pdfScanText, pdfText } from '../../../server/src/lib/texterkennung.js';
import { paperlessFuer } from '../../../server/src/lib/verbindungen.js';
import { dateiBody, dateiInhalt } from './anlagen.js';
import { hausTagSetzen } from './dokumentzugriff.js';
import { haeuserFuer, hausVon } from './haus.js';
import { kostenErkennen, type Bestand, type ERechnungKurz, type KostenErkannt } from './kosten-erkennung.js';
import { K, paperless } from './paperless.js';
import { GANZES_HAUS, ganzeHaeuser } from './zugriff.js';

/**
 * Belegeingang der Vermietung (25.12.2026): Datei in der Übersicht ablegen → Text lokal lesen → Vorschlag für die Kostenposition →
 * bestätigen → Kosten gebucht und Beleg in Paperless. Die Datei liegt im Portal nur, bis Paperless sie hat.
 */
type App = Parameters<NonNullable<ServerModule['routes']>>[0];
const PK = { display: 'miete.kosten:display', edit: 'miete.kosten:edit' };
const idParam = z.object({ id: z.coerce.number().int().positive() });
const benutzer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'Portal';
const de = (x: string) => `${x.slice(8, 10)}.${x.slice(5, 7)}.${x.slice(0, 4)}`;
export const DATEI_LIMIT = 20 * 1024 * 1024;
/** Base64 braucht ein Drittel mehr */
export const BODY_LIMIT = Math.ceil(DATEI_LIMIT * 1.4);

export interface KostenEingabe {
  kostenart_id: number; datum: string; von: string | null; bis: string | null; betrag: number; lieferant: string | null; belegnr: string | null;
  einheit_id: number | null; paperless_id: number | null; notiz: string | null; dauerkosten_id?: number | null;
}
type Anlegen = (req: FastifyRequest, b: KostenEingabe, haus: number, eingangId: number) => Promise<{ id: number }>;

async function bestand(haeuser: { id: number; nutzung: string }[]): Promise<Bestand> {
  const ids = haeuser.map((h) => h.id);
  const [strassen, kostenarten, dauer, versorgung, belege] = await Promise.all([
    sql`select id, strasse from miete.objekt where id = any(${ids}::int[])`,
    sql`select id, objekt_id, bezeichnung from miete.kostenarten where aktiv and objekt_id = any(${ids}::int[]) order by sort, bezeichnung`,
    sql`select id, objekt_id, kostenart_id, einheit_id, bezeichnung, anbieter, vertragsnummer, beginn::text as beginn, ende::text as ende from miete.dauerkosten where objekt_id = any(${ids}::int[]) order by id`,
    sql`select z.objekt_id, v.kostenart_id, v.anbieter, array[v.vertragsnummer, v.kundennummer, v.marktlokation, z.nummer] as nummern
          from miete.versorgung v join miete.zaehler z on z.id = v.zaehler_id where v.status = 'aktiv' and z.objekt_id = any(${ids}::int[]) order by v.beginn desc`,
    sql`select objekt_id, kostenart_id, einheit_id, lieferant from miete.kosten where lieferant is not null and objekt_id = any(${ids}::int[]) order by datum desc, id desc limit 1000`,
  ]);
  return { haeuser: haeuser.map((h) => ({ id: h.id, nutzung: h.nutzung, strasse: (strassen.find((s) => s.id === h.id)?.strasse as string | null) ?? null })),
    kostenarten, dauer, versorgung, belege } as unknown as Bestand;
}

/** Text einer Datei: E-Rechnung vor Textebene vor Texterkennung. Ein nicht lesbarer Scan ist kein Fehler – dann trägt der Benutzer ein. */
async function lesen(name: string, mime: string, daten: Buffer): Promise<{ mime: string; name: string; daten: Buffer; text: string; erechnung: ERechnungKurz | null }> {
  const e = await eRechnungAusDatei(name, mime, daten);
  const erechnung = e && { lieferant: e.rechnung.lieferant.name, nummer: e.rechnung.nummer, datum: e.rechnung.datum, brutto: e.rechnung.brutto, gutschrift: e.rechnung.art === 'Gutschrift' };
  if (daten.subarray(0, 5).toString('latin1') === '%PDF-') {
    let text = await pdfText(daten, 4).catch(() => '');
    if (text.replace(/\s/g, '').length < 50) text = await pdfScanText(daten, 2).catch(() => '');
    return { mime: 'application/pdf', name, daten, text, erechnung };
  }
  const bild = bildart(daten);
  if (bild) return { mime: bild === 'png' ? 'image/png' : 'image/jpeg', name, daten, text: await bildText(daten).catch(() => ''), erechnung: null };
  // reine XML-Rechnung: lesbare Fassung mit angehängter XML ablegen
  if (e) return { mime: 'application/pdf', name: name.replace(/\.xml$/i, '.pdf'), daten: await eRechnungPdf(e.rechnung, e.xml), text: eRechnungText(e.rechnung), erechnung };
  throw new BusinessError(`„${name}“ ist weder PDF noch Bild (JPEG, PNG) noch E-Rechnung.`);
}

/** Beleg einer Kostenposition nach Paperless; dauert es dort länger, trägt der Nachlauf die Nummer nach */
export async function belegAblegen(req: FastifyRequest, kostenId: number, datei: string, mime: string, daten: Buffer, o: { warteSekunden?: number; fertig?: () => Promise<void>; fehler?: (text: string) => Promise<void> } = {}) {
  const [k] = await sql`select k.datum::text as datum, k.von::text as von, k.bis::text as bis, k.betrag::float8 as betrag, k.lieferant, a.bezeichnung as kostenart, k.objekt_id, h.bezeichnung as haus
                          from miete.kosten k join miete.kostenarten a on a.id = k.kostenart_id join miete.objekt h on h.id = k.objekt_id where k.id = ${kostenId}`;
  if (!k) throw new BusinessError('Kostenposition nicht gefunden.', 404);
  const pl = await paperless();
  const verknuepfen = async (id: number) => {
    await change(req, (tx) => tx`update miete.kosten set paperless_id = ${id} where id = ${kostenId}`);
    const w = await hausTagSetzen(pl, id, k.objekt_id as number);
    await o.fertig?.();
    return w;
  };
  const e = await kontextAblegen(pl, K.beleg, 'miete', {
    kostenart: k.kostenart, lieferant: k.lieferant ?? '', datum: k.datum, betrag: k.betrag, zeitraum: k.von ? `${de(k.von)}–${de(k.bis)}` : '',
    objekt: k.haus ?? '', datei, heute: tagHeute(), benutzer: benutzer(req),
  }, daten, datei, { mime, benutzer: benutzer(req), warteSekunden: o.warteSekunden, nachlauf: {
    fertig: async (r) => { await verknuepfen(r.id); },
    fehler: (f) => { void o.fehler?.(String((f as Error)?.message ?? f).slice(0, 500)).catch(() => undefined); },
  } });
  if (e.id) { const w = await verknuepfen(e.id); if (w) e.warnungen.push(w); }
  return { id: e.id, warnungen: e.warnungen, text: e.id ? `In Paperless abgelegt (Dokument ${e.id}).` : 'An Paperless übergeben, die Verknüpfung folgt nach der Verarbeitung.' };
}

/** läuft gerade eine Ablage? Nach 20 Minuten gilt sie als abgebrochen (Neustart des Portals, Paperless hängt) */
export const ABLAGE_FREI = "(ablage_seit is null or ablage_seit < now() - interval '20 minutes')";
/** Eingangsdatei einer gebuchten Position ablegen; bis Paperless sie hat, bleibt sie im Portal und lässt sich erneut ablegen */
export async function eingangAblegen(req: FastifyRequest, id: number): Promise<string> {
  const [x] = await sql`update miete.eingang set ablage_seit = now(), ablage_fehler = null where id = ${id} and kosten_id is not null and inhalt is not null and ${sql.unsafe(ABLAGE_FREI)}
                        returning kosten_id, objekt_id, dateiname, mime, inhalt`;
  if (!x) return 'Der Beleg ist schon abgelegt, oder die Ablage läuft noch.';
  const fertig = async () => { await sql`update miete.eingang set inhalt = null, text = '', ablage_fehler = null, ablage_seit = null where id = ${id}`; };
  const fehler = async (t: string) => { await sql`update miete.eingang set ablage_fehler = ${t.slice(0, 500)}, ablage_seit = null where id = ${id} and inhalt is not null`; };
  try {
    // Früherer Versuch kam doch noch an (oder die Datei lag schon in Paperless): verknüpfen statt ein zweites Mal hochladen
    const pl = await paperless();
    const da = await pl.dokumentMitPruefsumme(createHash('md5').update(x.inhalt as Buffer).digest('hex')).catch(() => null);
    if (da) {
      await change(req, (tx) => tx`update miete.kosten set paperless_id = ${da} where id = ${x.kosten_id}`);
      const w = await hausTagSetzen(pl, da, x.objekt_id as number);
      await fertig();
      return [`Mit dem vorhandenen Paperless-Dokument ${da} verknüpft.`, w].filter(Boolean).join(' ');
    }
    const r = await belegAblegen(req, x.kosten_id as number, x.dateiname as string, x.mime as string, x.inhalt as Buffer, { warteSekunden: 8, fehler, fertig });
    return [r.text, ...r.warnungen].join(' ');
  } catch (e) {
    const t = (e as Error).message;
    await fehler(t);
    return `Die Ablage in Paperless ist fehlgeschlagen: ${t} Du kannst sie in der Übersicht wiederholen.`;
  }
}

export interface EingangZeile {
  id: number; haus_id: number; haus: string; dateiname: string; mime: string; erstellt_am: string; erstellt_von: string | null;
  kosten_id: number | null; ablage_fehler: string | null; ablage_laeuft: boolean; kostenart: string | null; dauerkosten: string | null; erkannt: KostenErkannt; buchbar: boolean;
}

export function eingangRoutes(app: App, anlegen: Anlegen) {
  /** offene Belege mit frischem Vorschlag: Was inzwischen gelernt oder angelegt wurde, zählt sofort mit */
  const offene = async (req: FastifyRequest, nurId?: number): Promise<EingangZeile[]> => {
    const haeuser = await ganzeHaeuser(req, await haeuserFuer(req));
    const rows = await sql`select id, objekt_id, dateiname, mime, text, erechnung, haus_gewaehlt, kosten_id, ablage_fehler, not ${sql.unsafe(ABLAGE_FREI)} as ablage_laeuft, erstellt_von,
                                  to_char(erstellt_am at time zone 'Europe/Berlin', 'YYYY-MM-DD') as erstellt_am
                             from miete.eingang where inhalt is not null and objekt_id = any(${haeuser.map((h) => h.id)}::int[]) ${nurId ? sql`and id = ${nurId}` : sql``} order by id`;
    if (!rows.length) return [];
    const b = await bestand(haeuser);
    return Promise.all(rows.map(async (r) => {
      const e = kostenErkennen(r.text as string, r.erechnung as ERechnungKurz | null, b, { haus: r.objekt_id as number, gewaehlt: r.haus_gewaehlt as boolean }, tagHeute());
      if (e.betrag && !r.kosten_id) {
        // derselbe Beleg schon gebucht (z. B. als Foto und als PDF)?
        const [da] = await sql`select datum::text as datum from miete.kosten where objekt_id = ${e.objekt_id} and betrag = ${e.betrag}
          and ((${e.belegnr}::text is not null and belegnr = ${e.belegnr}) or (datum = ${e.datum}::date and lieferant is not distinct from ${e.lieferant})) limit 1`;
        if (da) e.hinweise.unshift(`Vielleicht schon gebucht (${de(da.datum as string)}, gleicher Betrag)`);
      }
      return {
        id: r.id, haus_id: e.objekt_id, haus: haeuser.find((h) => h.id === e.objekt_id)?.bezeichnung ?? '', dateiname: r.dateiname, mime: r.mime, erstellt_am: r.erstellt_am, erstellt_von: r.erstellt_von,
        kosten_id: r.kosten_id, ablage_fehler: r.ablage_fehler, ablage_laeuft: r.ablage_laeuft, kostenart: b.kostenarten.find((k) => k.id === e.kostenart_id)?.bezeichnung ?? null,
        dauerkosten: b.dauer.find((d) => d.id === e.dauerkosten_id)?.bezeichnung ?? null, erkannt: e, buchbar: !r.kosten_id && !e.hinweise.length,
      } as EingangZeile;
    }));
  };

  app.get('/eingang', { preHandler: requireAuth(PK.edit) }, async (req) => ({ eingerichtet: !!(await paperlessFuer('miete')), zeilen: await offene(req) }));
  app.get('/eingang/:id', { preHandler: requireAuth(PK.edit) }, async (req) => {
    const [x] = await offene(req, idParam.parse(req.params).id);
    if (!x || x.kosten_id) throw new BusinessError('Der Beleg ist schon gebucht oder verworfen.', 404);
    return x;
  });
  app.post('/eingang', { preHandler: requireAuth(PK.edit), bodyLimit: BODY_LIMIT }, async (req) => {
    const d = dateiBody.parse(req.body);
    await paperless();   // ohne Paperless gäbe es keinen Ort für die Datei – gleich sagen
    const roh = dateiInhalt(d.data);
    if (!roh.length || roh.length > DATEI_LIMIT) throw new BusinessError(`„${d.name}“ ist leer oder größer als 20 MB.`);
    const haeuser = await ganzeHaeuser(req, await haeuserFuer(req));
    if (!haeuser.length) throw new BusinessError(GANZES_HAUS, 403);
    const pruefsumme = createHash('sha256').update(roh).digest('hex');
    const [da] = await sql`select objekt_id, kosten_id from miete.eingang where pruefsumme = ${pruefsumme}`;
    if (da) throw new BusinessError(`„${d.name}“ ist schon ${da.kosten_id ? 'gebucht' : 'im Eingang'}.`);
    const f = await lesen(d.name, d.data.slice(5, d.data.indexOf(';')), roh);
    const gewaehlt = await hausVon(req);
    const haus = haeuser.find((h) => h.id === gewaehlt.id) ?? haeuser[0];
    const text = f.text.replace(/\0/g, '').slice(0, 60_000);
    return change(req, async (tx) => {
      const [r] = await tx`insert into miete.eingang ${tx({ objekt_id: haus.id, dateiname: f.name, mime: f.mime, groesse: f.daten.length, pruefsumme, inhalt: f.daten, text, erechnung: f.erechnung ? tx.json(f.erechnung as any) : null, erstellt_von: benutzer(req) } as any)}
                           on conflict (pruefsumme) do nothing returning id`;
      if (!r) throw new BusinessError(`„${d.name}“ ist schon im Eingang.`);
      return { id: r.id as number, gelesen: !!text.trim() || !!f.erechnung };
    });
  });
  app.get('/eingang/:id/datei', { preHandler: requireAuth(PK.edit) }, async (req, reply) => {
    const [x] = await sql`select dateiname, mime, inhalt from miete.eingang where id = ${idParam.parse(req.params).id} and inhalt is not null`;
    if (!x) throw new BusinessError('Die Datei liegt nicht mehr im Eingang.', 404);
    return reply.type(x.mime as string).header('x-content-type-options', 'nosniff').header('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(x.dateiname as string)}`).send(x.inhalt);
  });
  /** anderes Haus: Kostenarten und Verträge sind je Haus verschieden, der Vorschlag entsteht neu */
  app.put('/eingang/:id/haus', { preHandler: requireAuth(PK.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    const { haus_id } = z.object({ haus_id: z.coerce.number().int().positive() }).parse(req.body);
    if (!(await ganzeHaeuser(req, await haeuserFuer(req))).some((h) => h.id === haus_id)) throw new BusinessError('Kein Zugriff auf dieses Haus.', 403);
    await change(req, (tx) => tx`update miete.eingang set objekt_id = ${haus_id}, haus_gewaehlt = true where id = ${id} and kosten_id is null`);
    return { ok: true };
  });
  /** eindeutigen Vorschlag ohne Dialog buchen – gerechnet wird mit dem Vorschlag des Servers, nicht mit Werten der Oberfläche */
  app.post('/eingang/:id/buchen', { preHandler: requireAuth(PK.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    const { betrag, haus_id } = z.object({ betrag: z.number(), haus_id: z.number() }).parse(req.body);
    const [x] = await offene(req, id);
    if (!x || x.kosten_id) throw new BusinessError('Der Beleg ist schon gebucht oder verworfen.', 404);
    const e = x.erkannt;
    if (!x.buchbar || e.betrag !== betrag || e.objekt_id !== haus_id) throw new BusinessError('Der Vorschlag hat sich geändert. Bitte prüfe den Beleg vor dem Buchen.');
    await anlegen(req, { kostenart_id: e.kostenart_id!, datum: e.datum!, von: e.von, bis: e.bis, betrag: e.betrag!, lieferant: e.lieferant, belegnr: e.belegnr, einheit_id: e.einheit_id, paperless_id: null, notiz: null, dauerkosten_id: e.dauerkosten_id }, e.objekt_id, id);
    return { text: `Gebucht. ${await eingangAblegen(req, id)}` };
  });
  app.post('/eingang/:id/ablegen', { preHandler: requireAuth(PK.edit) }, async (req) => ({ text: await eingangAblegen(req, idParam.parse(req.params).id) }));
  app.delete('/eingang/:id', { preHandler: requireAuth(PK.edit) }, async (req) => {
    const { id } = idParam.parse(req.params);
    await change(req, async (tx) => {
      const r = await tx`delete from miete.eingang where id = ${id} and kosten_id is null`;
      if (!r.count) throw new BusinessError('Der Beleg ist schon gebucht.', 404);
    }, { action: 'LOESCHEN' });
    return { ok: true };
  });
}
