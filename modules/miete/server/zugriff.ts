import type { FastifyReply, FastifyRequest } from 'fastify';
import { sql } from '../../../server/src/db.js';
import { BusinessError } from '../../../server/src/errors.js';

/**
 * Zugriff je Haus bzw. Wohnung (20.12.2026, Torsten) – Tabelle miete.zugriff, gepflegt unter Haus und Mieter → Zugriff.
 *
 * - Benutzer ohne Eintrag (und API-Schlüssel): unbeschränkt, alle Häuser – wie bisher.
 * - Eintrag ohne Wohnung: das ganze Haus.
 * - Eintrag mit Wohnung: im Haus nur diese Wohnung(en) – ihre Zähler und die Zähler des Hauses ohne Wohnung (sehen und
 *   ablesen), Versorgungsverträge dieser Zähler, das eigene Mietverhältnis mit Mieteingängen und der eigene Anteil der
 *   Nebenkostenabrechnung. Alles andere (laufende Kosten, Übersicht, Pflege von Haus, Wohnungen, Kostenarten …) braucht
 *   das ganze Haus.
 *
 * Was angesehen oder geändert werden darf, regelt weiter die Rolle; der Zugriff schränkt nur ein, worauf.
 * Durchgesetzt wird er zentral im preHandler `zugriffPruefen` (alle Routen unter /api/m/miete) und beim Lesen der Listen.
 */

/** Haus-id → null (ganzes Haus) oder die erlaubten Wohnungen; null insgesamt = unbeschränkt */
export type Bereich = Map<number, Set<number> | null> | null;

export async function bereichFuerBenutzer(userId: string | null | undefined): Promise<Bereich> {
  if (!userId) return null;
  const rows = await sql`select objekt_id, einheit_id from miete.zugriff where user_id = ${userId}`;
  if (!rows.length) return null;
  const b = new Map<number, Set<number> | null>();
  for (const r of rows) {
    const o = r.objekt_id as number;
    if (r.einheit_id == null) { b.set(o, null); continue; }
    const vorher = b.get(o);
    if (vorher === null) continue; // ganzes Haus schlägt einzelne Wohnungen
    (vorher ?? b.set(o, new Set()).get(o)!).add(r.einheit_id as number);
  }
  return b;
}

const cache = new WeakMap<FastifyRequest, Promise<Bereich>>();
/** Bereich des angemeldeten Benutzers (je Anfrage einmal gelesen) */
export function bereichVon(req: FastifyRequest): Promise<Bereich> {
  let p = cache.get(req);
  if (!p) { p = bereichFuerBenutzer(req.user?.id); cache.set(req, p); }
  return p;
}

/** Wohnungen, auf die der Benutzer im Haus beschränkt ist; null = ganzes Haus */
export async function wohnungen(req: FastifyRequest, o: number): Promise<Set<number> | null> {
  const b = await bereichVon(req);
  if (!b) return null;
  // Haus ohne Eintrag: nichts sichtbar (hausVon lässt es ohnehin nicht zu)
  return b.has(o) ? b.get(o)! : new Set();
}

/** aus den zugänglichen Häusern die ohne Beschränkung auf einzelne Wohnungen */
export async function ganzeHaeuser<T extends { id: number }>(req: FastifyRequest, hs: T[]): Promise<T[]> {
  const b = await bereichVon(req);
  return b ? hs.filter((h) => b.get(h.id) === null) : hs;
}

/** Zähler sichtbar: ganzes Haus, Zähler einer erlaubten Wohnung oder Zähler des Hauses ohne Wohnung */
export const zaehlerSichtbar = (w: Set<number> | null, einheitId: number | null) => !w || einheitId == null || w.has(einheitId);

export const GANZES_HAUS = 'Dafür ist der Zugriff auf das ganze Haus nötig – du bist auf deine Wohnung beschränkt.';

/**
 * Routen, die auch mit Zugriff auf einzelne Wohnungen gehen („METHODE /pfad“ ohne Präfix /api/m/miete). Listen filtern die
 * Routen selbst; Einträge mit :id prüft `zugriffPruefen` über `ZUORDNUNG`.
 */
const NUR_WOHNUNG = new Set([
  'GET /haeuser', 'GET /objekt', 'GET /einheiten', 'GET /vertraege', 'GET /kostenarten', 'GET /zugriff/ich',
  'GET /zaehler', 'POST /zaehler/:id/ablesungen', 'DELETE /ablesungen/:id',
  // Übersicht und Bestätigen gelten für alle Häuser: Die Routen lassen nur Häuser mit vollem Zugriff zu
  'GET /cockpit', 'POST /zahlungen/bestaetigen', 'GET /eingang', 'POST /eingang',
  'GET /zahlungen', 'GET /abrechnung', 'GET /abrechnungen/:id/pdf', 'GET /paperless/status',
  // Datei eines verknüpften Paperless-Dokuments: die Prüfung je Dokument macht dokumentzugriff.ts (eigene Abrechnung, Verträge eigener Zähler)
  'GET /paperless/:id/datei',
  'GET /versorgung', 'POST /versorgung', 'PUT /versorgung/:id', 'DELETE /versorgung/:id', 'GET /versorgung/:id/zugang',
  'POST /versorgung/:id/preise', 'PUT /versorgung/preise/:id', 'DELETE /versorgung/preise/:id', 'POST /versorgung/auslesen',
  'POST /versorgung/:id/anlagen', 'POST /versorgung/:id/links', 'DELETE /versorgung/anlagen/:id', 'GET /versorgung/anlagen/:id',
]);

/** Ort eines Objekts: Haus und Wohnung (null = gehört dem ganzen Haus); zaehler = Hauszähler ohne Wohnung zählt als sichtbar */
interface Ort { objekt_id: number; einheit_id: number | null; zaehler?: boolean }
const ueberVertrag = (id: number) => sql`select e.objekt_id, e.id as einheit_id from miete.vertraege v join miete.einheiten e on e.id = v.einheit_id where v.id = ${id}`;
const ueberZaehler = (id: number) => sql`select objekt_id, einheit_id, true as zaehler from miete.zaehler where id = ${id}`;
const ueberVersorgung = (id: number) => sql`select z.objekt_id, z.einheit_id, true as zaehler from miete.versorgung v join miete.zaehler z on z.id = v.zaehler_id where v.id = ${id}`;
const ueberDauerkosten = (id: number) => sql`select objekt_id, null::int as einheit_id from miete.dauerkosten where id = ${id}`;
const ZUORDNUNG: Record<string, (id: number) => Promise<readonly Record<string, unknown>[]>> = {
  '/haeuser/:id': (id) => sql`select id as objekt_id, null::int as einheit_id from miete.objekt where id = ${id}`,
  '/einheiten/:id': (id) => sql`select objekt_id, id as einheit_id from miete.einheiten where id = ${id}`,
  '/vertraege/:id': ueberVertrag,
  '/vertraege/:id/konditionen': ueberVertrag,
  '/konditionen/:id': async (id) => { const [k] = await sql`select vertrag_id from miete.konditionen where id = ${id}`; return k ? ueberVertrag(k.vertrag_id as number) : []; },
  '/kostenarten/:id': (id) => sql`select objekt_id, null::int as einheit_id from miete.kostenarten where id = ${id}`,
  '/zahlungen/:id': async (id) => { const [z] = await sql`select vertrag_id from miete.zahlungen where id = ${id}`; return z ? ueberVertrag(z.vertrag_id as number) : []; },
  '/zahlungen/:id/fehlt': async (id) => { const [z] = await sql`select vertrag_id from miete.zahlungen where id = ${id}`; return z ? ueberVertrag(z.vertrag_id as number) : []; },
  '/kosten/:id': (id) => sql`select objekt_id, null::int as einheit_id from miete.kosten where id = ${id}`,
  '/dauerkosten/:id': ueberDauerkosten, '/dauerkosten/:id/betraege': ueberDauerkosten, '/dauerkosten/:id/belege': ueberDauerkosten,
  '/dauerkosten/:id/anlagen': ueberDauerkosten, '/dauerkosten/:id/links': ueberDauerkosten,
  '/dauerkosten/betraege/:id': (id) => sql`select d.objekt_id, null::int as einheit_id from miete.dauerkosten_betraege b join miete.dauerkosten d on d.id = b.dauerkosten_id where b.id = ${id}`,
  '/dauerkosten/anlagen/:id': (id) => sql`select d.objekt_id, null::int as einheit_id from miete.dauerkosten_anlagen a join miete.dauerkosten d on d.id = a.dauerkosten_id where a.id = ${id}`,
  ...Object.fromEntries(['', '/datei', '/haus', '/buchen', '/ablegen'].map((x) => [`/eingang/:id${x}`, (id: number) => sql`select objekt_id, null::int as einheit_id from miete.eingang where id = ${id}`])),
  '/kosten/:id/beleg': (id) => sql`select objekt_id, null::int as einheit_id from miete.kosten where id = ${id}`,
  '/zaehler/:id': ueberZaehler,
  '/zaehler/:id/aktiv': ueberZaehler,
  '/zaehler/:id/ablesungen': ueberZaehler,
  '/zaehler/:id/shelly': ueberZaehler,
  '/zaehler/:id/shelly/test': ueberZaehler,
  '/zaehler/:id/shelly/abruf': ueberZaehler,
  '/ablesungen/:id': async (id) => { const [a] = await sql`select zaehler_id from miete.ablesungen where id = ${id}`; return a ? ueberZaehler(a.zaehler_id as number) : []; },
  '/abrechnungen/:id': async (id) => { const [a] = await sql`select vertrag_id from miete.abrechnungen where id = ${id}`; return a ? ueberVertrag(a.vertrag_id as number) : []; },
  '/abrechnung/versand/:id/pdf': async (id) => { const [a] = await sql`select vertrag_id from miete.abrechnung_versand where id = ${id}`; return a ? ueberVertrag(a.vertrag_id as number) : []; },
  '/versorgung/:id': ueberVersorgung,
  '/versorgung/:id/zugang': ueberVersorgung,
  '/versorgung/:id/preise': ueberVersorgung,
  '/versorgung/:id/anlagen': ueberVersorgung,
  '/versorgung/:id/links': ueberVersorgung,
  '/versorgung/preise/:id': async (id) => { const [p] = await sql`select versorgung_id from miete.versorgung_preise where id = ${id}`; return p ? ueberVersorgung(p.versorgung_id as number) : []; },
  '/versorgung/anlagen/:id': async (id) => { const [a] = await sql`select versorgung_id from miete.versorgung_anlagen where id = ${id}`; return a ? ueberVersorgung(a.versorgung_id as number) : []; },
};
for (const p of ['/abrechnungen/:id/versendet', '/abrechnungen/:id/senden', '/abrechnungen/:id/abschlag', '/abrechnungen/:id/pdf', '/abrechnungen/:id/paperless']) ZUORDNUNG[p] = ZUORDNUNG['/abrechnungen/:id'];

const verboten = (text: string) => new BusinessError(text, 403);

/** Beleg aus dem Eingang beim Buchen (steht im Rumpf, nicht im Pfad): nur aus einem Haus, das der Benutzer ganz sehen darf */
export async function eingangZugriff(req: FastifyRequest, id: number): Promise<void> {
  const b = await bereichVon(req);
  if (!b) return;
  const [x] = await sql`select objekt_id from miete.eingang where id = ${id}`;
  if (x && b.get(x.objekt_id as number) !== null) throw verboten('Kein Zugriff auf diesen Beleg.');
}

/**
 * Das private Paperless der Vermietung hält die Dokumente aller Häuser (auch des selbst bewohnten). Frei darin suchen, beliebige
 * Dokumente öffnen und per Nummer verknüpfen darf deshalb nur, wer auf keine Häuser oder Wohnungen beschränkt ist (20.12.2026).
 */
export async function paperlessFreiPruefen(req: FastifyRequest): Promise<void> {
  if (await bereichVon(req)) throw verboten('Die Suche im Paperless der Vermietung gibt es nur mit Zugriff auf alle Häuser – du bist auf einzelne Häuser oder Wohnungen beschränkt.');
}

function ortPruefen(b: Map<number, Set<number> | null>, ort: Ort, schluessel: string) {
  if (!b.has(ort.objekt_id)) throw verboten('Kein Zugriff auf dieses Haus.');
  const w = b.get(ort.objekt_id)!;
  if (!w) return;
  if (!NUR_WOHNUNG.has(schluessel)) throw verboten(GANZES_HAUS);
  const sichtbar = ort.einheit_id == null ? !!ort.zaehler : w.has(ort.einheit_id);
  if (!sichtbar) throw verboten('Kein Zugriff – das gehört zu einer anderen Wohnung.');
}

/**
 * preHandler für alle Routen der Vermietung: beschränkte Benutzer nur in ihren Häusern bzw. Wohnungen. Objekte mit :id werden
 * über ihren Ort geprüft (auch über Hausgrenzen hinweg), alle anderen Routen über das gewählte Haus.
 */
export function zugriffPruefen(hausVon: (req: FastifyRequest) => Promise<{ id: number }>) {
  return async (req: FastifyRequest, _reply: FastifyReply) => {
    if (!req.user) return;
    const b = await bereichVon(req);
    if (!b) return;
    const pfad = (req.routeOptions.url ?? '').replace(/^\/api\/m\/miete/, '');
    const schluessel = `${req.method} ${pfad}`;
    if (schluessel === 'GET /haeuser') return;
    if (schluessel === 'POST /haeuser') throw verboten('Weitere Häuser legen nur Benutzer ohne Beschränkung auf Häuser oder Wohnungen an.');
    const id = Number((req.params as Record<string, string> | undefined)?.id);
    const zu = ZUORDNUNG[pfad];
    if (zu && id) {
      const [ort] = await zu(id);
      if (ort) ortPruefen(b, ort as unknown as Ort, schluessel);
      // Verweis im Rumpf (Vertrag auf einen anderen Zähler umhängen)
      await rumpfPruefen(req, b, schluessel);
      return;
    }
    const h = await hausVon(req);
    const w = b.get(h.id)!;
    if (w && !NUR_WOHNUNG.has(schluessel)) throw verboten(GANZES_HAUS);
    await rumpfPruefen(req, b, schluessel);
  };
}

async function rumpfPruefen(req: FastifyRequest, b: Map<number, Set<number> | null>, schluessel: string) {
  const zid = Number((req.body as Record<string, unknown> | undefined)?.zaehler_id);
  if (!zid || !['POST /versorgung', 'PUT /versorgung/:id'].includes(schluessel)) return;
  const [ort] = await ueberZaehler(zid);
  if (ort) ortPruefen(b, ort as unknown as Ort, schluessel);
}
