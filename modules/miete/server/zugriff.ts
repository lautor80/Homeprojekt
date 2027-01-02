import type { FastifyReply, FastifyRequest } from 'fastify';
import { can } from '../../../server/src/auth.js';
import { sql } from '../../../server/src/db.js';
import { BusinessError } from '../../../server/src/errors.js';
import { heute as tagHeute } from '../../../server/src/datum.js';
import { plusTage, ueberlappung } from './logik.js';

/**
 * Zugriff je Haus bzw. Wohnung (20.12.2026, Torsten) – Tabelle miete.zugriff, gepflegt beim Haus im Reiter Mieter.
 *
 * - Benutzer ohne Eintrag (und API-Schlüssel): unbeschränkt, alle Häuser – wie bisher. Ausnahme: Mieter (Recht „Meine Wohnung“) sehen
 *   ohne Eintrag nichts.
 * - Eintrag ohne Wohnung: das ganze Haus.
 * - Eintrag mit Wohnung: im Haus nur diese Wohnung(en) – ihre Zähler und die Zähler des Hauses ohne Wohnung (sehen und
 *   ablesen), Versorgungsverträge dieser Zähler, das eigene Mietverhältnis mit Mieteingängen und der eigene Anteil der
 *   Nebenkostenabrechnung. Alles andere (laufende Kosten, Übersicht, Pflege von Haus, Wohnungen, Kostenarten …) braucht
 *   das ganze Haus.
 *
 * - Eintrag mit Mietverhältnis (25.12.2026): wie die Wohnung, aber nur für die Mietzeit – Stände und Verträge des Vorgängers und
 *   Nachfolgers bleiben verborgen. Ab `gesperrt_ab` sieht der Benutzer nichts mehr.
 *
 * Was angesehen oder geändert werden darf, regelt weiter die Rolle; der Zugriff schränkt nur ein, worauf.
 * Durchgesetzt wird er zentral im preHandler `zugriffPruefen` (alle Routen unter /api/m/miete) und beim Lesen der Listen.
 */

/** Recht der Mieterseite „Meine Wohnung“: Wer es hat (und nicht selbst pflegt), sieht nur, was ihm zugeordnet ist – ohne Zuordnung nichts */
export const MEINE = 'miete.meine:display';
export const nurZugeordnet = (darf: (p: string) => boolean) => darf(MEINE) && !darf('miete.stammdaten:edit');

export interface Zeitspanne { von: string; bis: string | null }
export interface Mietzeit extends Zeitspanne { vertrag_id: number }
/** erlaubte Wohnungen; `mietzeiten` für Wohnungen, die der Benutzer nur als Mieter sieht (sonst ohne Zeitgrenze) */
export type Wohnbereich = Set<number> & { mietzeiten?: Map<number, Mietzeit[]> };
/** Haus-id → null (ganzes Haus) oder die erlaubten Wohnungen; null insgesamt = unbeschränkt */
export type Bereich = Map<number, Wohnbereich | null> | null;

export async function bereichFuerBenutzer(userId: string | null | undefined): Promise<Bereich> {
  if (!userId) return null;
  const rows = await sql`select z.objekt_id, coalesce(v.einheit_id, z.einheit_id) as einheit_id, z.vertrag_id, v.beginn::text as von, v.ende::text as bis,
                                coalesce(z.gesperrt_ab <= ${tagHeute()}, false) as gesperrt
                           from miete.zugriff z left join miete.vertraege v on v.id = z.vertrag_id where z.user_id = ${userId}
                          order by z.vertrag_id nulls first`;
  if (!rows.length) return null;
  // beendete Zugänge zählen nicht mehr – ohne weiteren Eintrag bleibt der Bereich leer (nicht unbeschränkt)
  const b = new Map<number, Wohnbereich | null>();
  for (const r of rows.filter((x) => !x.gesperrt)) {
    const o = r.objekt_id as number;
    if (r.einheit_id == null) { b.set(o, null); continue; }
    if (b.get(o) === null) continue; // ganzes Haus schlägt einzelne Wohnungen
    const w = b.get(o) ?? b.set(o, new Set<number>()).get(o)!;
    const e = r.einheit_id as number;
    if (r.vertrag_id == null) { w.add(e); continue; }
    if (w.has(e) && !w.mietzeiten?.has(e)) continue; // die ganze Wohnung schlägt ein Mietverhältnis darin
    w.add(e);
    w.mietzeiten ??= new Map();
    (w.mietzeiten.get(e) ?? w.mietzeiten.set(e, []).get(e)!).push({ vertrag_id: r.vertrag_id as number, von: r.von as string, bis: (r.bis as string | null) ?? null });
  }
  return b;
}

/** Mietverhältnis sichtbar: ganzes Haus, freie Wohnung oder das eigene Mietverhältnis */
export function vertragSichtbar(w: Wohnbereich | null, v: { id: number; einheit_id: number }): boolean {
  if (!w) return true;
  const zeiten = w.mietzeiten?.get(v.einheit_id);
  return w.has(v.einheit_id) && (!zeiten || zeiten.some((z) => z.vertrag_id === v.id));
}
/** Mietverhältnisse, denen der Benutzer selbst zugeordnet ist (nicht: ganze Wohnung oder ganzes Haus) */
export const eigeneVertraege = (w: Wohnbereich | null): number[] => [...(w?.mietzeiten?.values() ?? [])].flat().map((z) => z.vertrag_id);
/** Zeiten, für die Zähler einer Wohnung (null = Zähler des Hauses) sichtbar sind; null = ohne Grenze */
export function sichtZeiten(w: Wohnbereich | null, einheitId: number | null): Zeitspanne[] | null {
  if (!w?.mietzeiten) return null;
  if (einheitId != null) return w.mietzeiten.get(einheitId) ?? null;
  return [...w].every((e) => w.mietzeiten!.has(e)) ? [...w.mietzeiten.values()].flat() : null;
}
/** Ablesung in der Mietzeit: vom Vortag des Einzugs bis zum Tag nach dem Auszug (so rechnet auch die Abrechnung) */
export const inZeiten = (zeiten: Zeitspanne[] | null, datum: string) =>
  !zeiten || zeiten.some((z) => datum >= plusTage(z.von, -1) && (!z.bis || datum <= plusTage(z.bis, 1)));
/** überschneidet ein Zeitraum (Versorgungsvertrag) die Mietzeit? */
export const beruehrtZeiten = (zeiten: Zeitspanne[] | null, von: string, bis: string | null) =>
  !zeiten || zeiten.some((z) => ueberlappung(z.von, z.bis, von, bis));

/**
 * Versorgungsvertrag sichtbar: Am Zähler einer Wohnung nur Verträge, die in der eigenen Mietzeit begonnen haben – ein nicht beendeter
 * Vertrag des Vormieters liefe sonst samt Zugangsdaten in die Mietzeit des Nachfolgers hinein. Am Hauszähler zählt die Überschneidung.
 */
export function versorgungSichtbar(w: Wohnbereich | null, einheitId: number | null, von: string, bis: string | null): boolean {
  if (!zaehlerSichtbar(w, einheitId)) return false;
  const zeiten = sichtZeiten(w, einheitId);
  return einheitId == null ? beruehrtZeiten(zeiten, von, bis) : !zeiten || zeiten.some((z) => von >= z.von && (!z.bis || von <= z.bis));
}

const cache = new WeakMap<FastifyRequest, Promise<Bereich>>();
/** Bereich des angemeldeten Benutzers (je Anfrage einmal gelesen) */
export function bereichVon(req: FastifyRequest): Promise<Bereich> {
  let p = cache.get(req);
  if (!p) {
    p = bereichFuerBenutzer(req.user?.id).then((b) => b ?? (req.user && !req.user.apiKey && nurZugeordnet((r) => can(req, r)) ? new Map() : null));
    cache.set(req, p);
  }
  return p;
}

/** Wohnungen, auf die der Benutzer im Haus beschränkt ist; null = ganzes Haus */
export async function wohnungen(req: FastifyRequest, o: number): Promise<Wohnbereich | null> {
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
export const zaehlerSichtbar = (w: Wohnbereich | null, einheitId: number | null) => !w || einheitId == null || w.has(einheitId);

export const GANZES_HAUS = 'Dafür ist der Zugriff auf das ganze Haus nötig – du bist auf deine Wohnung beschränkt.';

/**
 * Routen, die auch mit Zugriff auf einzelne Wohnungen gehen („METHODE /pfad“ ohne Präfix /api/m/miete). Listen filtern die
 * Routen selbst; Einträge mit :id prüft `zugriffPruefen` über `ZUORDNUNG`.
 */
const NUR_WOHNUNG = new Set([
  'GET /haeuser', 'GET /objekt', 'GET /einheiten', 'GET /vertraege', 'GET /kostenarten', 'GET /zugriff/ich', 'GET /meine',
  // foto-lesen liest nur das mitgeschickte Foto; foto-ziele filtert selbst nach Haus und Wohnung
  'GET /zaehler', 'GET /zaehler/trends', 'GET /zaehler/auswertung', 'GET /zaehler/:id/jahresvergleich', 'POST /zaehler/foto-lesen', 'GET /zaehler/foto-ziele', 'POST /zaehler/:id/ablesungen', 'POST /zaehler/:id/ablesungen/pruefen', 'DELETE /ablesungen/:id',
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
interface Ort { objekt_id: number; einheit_id: number | null; zaehler?: boolean; vertrag_id?: number; von?: string; bis?: string | null; /** noch nicht verschickte Abrechnung */ entwurf?: boolean }
const ueberVertrag = (id: number) => sql`select e.objekt_id, e.id as einheit_id, v.id as vertrag_id from miete.vertraege v join miete.einheiten e on e.id = v.einheit_id where v.id = ${id}`;
const ueberZaehler = (id: number) => sql`select objekt_id, einheit_id, true as zaehler from miete.zaehler where id = ${id}`;
const ueberVersorgung = (id: number) => sql`select z.objekt_id, z.einheit_id, true as zaehler, v.beginn::text as von, v.ende::text as bis from miete.versorgung v join miete.zaehler z on z.id = v.zaehler_id where v.id = ${id}`;
const ueberDauerkosten = (id: number) => sql`select objekt_id, null::int as einheit_id from miete.dauerkosten where id = ${id}`;
const ZUORDNUNG: Record<string, (id: number) => Promise<readonly Record<string, unknown>[]>> = {
  '/haeuser/:id': (id) => sql`select id as objekt_id, null::int as einheit_id from miete.objekt where id = ${id}`,
  '/einheiten/:id': (id) => sql`select objekt_id, id as einheit_id from miete.einheiten where id = ${id}`,
  '/vertraege/:id': ueberVertrag,
  '/vertraege/:id/konditionen': ueberVertrag,
  '/vertraege/:id/wechsel': ueberVertrag, '/vertraege/:id/auszug': ueberVertrag, '/vertraege/:id/kaution': ueberVertrag, '/vertraege/:id/zugang': ueberVertrag, '/vertraege/:id/zugang/binden': ueberVertrag,
  '/kautionen/:id': async (id) => { const [k] = await sql`select vertrag_id from miete.kautionen where id = ${id}`; return k ? ueberVertrag(k.vertrag_id as number) : []; },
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
  '/zaehler/:id/nummer': ueberZaehler,
  '/zaehler/:id/ablesungen': ueberZaehler,
  '/zaehler/:id/ablesungen/pruefen': ueberZaehler,
  '/zaehler/:id/shelly': ueberZaehler,
  '/zaehler/:id/shelly/test': ueberZaehler,
  '/zaehler/:id/shelly/abruf': ueberZaehler,
  '/ablesungen/:id': async (id) => { const [a] = await sql`select zaehler_id from miete.ablesungen where id = ${id}`; return a ? ueberZaehler(a.zaehler_id as number) : []; },
  '/abrechnungen/:id': (id) => sql`select e.objekt_id, e.id as einheit_id, v.id as vertrag_id, a.versendet_am is null as entwurf from miete.abrechnungen a join miete.vertraege v on v.id = a.vertrag_id join miete.einheiten e on e.id = v.einheit_id where a.id = ${id}`,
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

/** Objekttypen der Änderungsbelege, deren Schlüssel eine Nummer ist, mit der Route zum Auffinden des Hauses */
const BELEG_ORT: Record<string, string> = { MIETOBJEKT: '/haeuser/:id', MIETVERTRAG: '/vertraege/:id', MIETZAHLUNG: '/zahlungen/:id', ZAEHLER: '/zaehler/:id', VERSORGUNG: '/versorgung/:id',
  MIETKOSTEN: '/kosten/:id', DAUERKOSTEN: '/dauerkosten/:id', BELEGEINGANG: '/eingang/:id' };
/**
 * Änderungsbelege (25.12.2026): Sie zeigen auch, was die Listen ausblenden (Vormieter, Notiz, Kaution, alte Stände). Beschränkte
 * Benutzer sehen deshalb nur Belege einzelner Objekte aus Häusern, die sie ganz sehen; Mieter und die freie Suche: keine.
 */
export async function belegErlaubt(req: FastifyRequest, objekt?: { type: string; key: string }): Promise<boolean> {
  const b = await bereichVon(req);
  if (!b) return true;
  const zu = objekt && ZUORDNUNG[BELEG_ORT[objekt.type] ?? ''], id = Number(objekt?.key);
  if (!zu || !Number.isInteger(id) || id <= 0 || id > 2_147_483_647) return false;
  const [ort] = await zu(id);
  return !!ort && b.get(ort.objekt_id as number) === null;
}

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

/** Zugriffe pflegen (wer welches Haus, welche Wohnung, welches Mietverhältnis sieht) */
export async function zugriffPflegen(req: FastifyRequest): Promise<void> {
  if (await bereichVon(req)) throw verboten('Den Zugriff pflegen nur Benutzer ohne eigene Beschränkung auf Häuser oder Wohnungen.');
}

function ortPruefen(b: Map<number, Wohnbereich | null>, ort: Ort, schluessel: string) {
  if (!b.has(ort.objekt_id)) throw verboten('Kein Zugriff auf dieses Haus.');
  const w = b.get(ort.objekt_id)!;
  if (!w) return;
  if (!NUR_WOHNUNG.has(schluessel)) throw verboten(GANZES_HAUS);
  const sichtbar = ort.einheit_id == null ? !!ort.zaehler : w.has(ort.einheit_id);
  if (!sichtbar) throw verboten('Kein Zugriff – das gehört zu einer anderen Wohnung.');
  if (ort.vertrag_id != null && !vertragSichtbar(w, { id: ort.vertrag_id, einheit_id: ort.einheit_id! })) throw verboten('Kein Zugriff – das gehört zu einem anderen Mietverhältnis.');
  // Verträge am Hauszähler gehören dem Vermieter: Mieter sehen sie nur
  if (ort.zaehler && ort.einheit_id == null && w.mietzeiten && /^(POST|PUT|DELETE) \/versorgung/.test(schluessel)) throw verboten('Den Vertrag am Zähler des Hauses pflegt dein Vermieter.');
  if (ort.entwurf) throw verboten('Die Abrechnung ist noch nicht verschickt.');
  if (ort.von && !versorgungSichtbar(w, ort.einheit_id, ort.von, ort.bis ?? null)) throw verboten('Kein Zugriff – der Vertrag liegt außerhalb deiner Mietzeit.');
}

/**
 * Zugangsdaten zum Versorger: Mieter nur für ihre eigenen Zähler. Verträge am Hauszähler gehören dem Vermieter.
 */
export async function zugangsdatenPruefen(req: FastifyRequest, versorgungId: number): Promise<void> {
  const [v] = await ueberVersorgung(versorgungId);
  if (!v || v.einheit_id != null) return;
  if ((await wohnungen(req, v.objekt_id as number))?.mietzeiten) throw verboten('Die Zugangsdaten für den Vertrag des Hauses hat dein Vermieter.');
}

/**
 * Ablesung löschen: auf Wohnungen beschränkte Benutzer nur selbst erfasste, Mieter nur in ihrer Mietzeit. „Nur Zählerstände erfassen“
 * genügt dafür dem Mieter (Tippfehler), nicht dem Hausmeister.
 */
export async function ablesungLoeschenErlaubt(req: FastifyRequest, o: number, a: { zaehler_id: number; datum: string; erfasst_von: string | null }): Promise<void> {
  const w = await wohnungen(req, o);
  if (!can(req, 'miete.zaehler:edit') && !(w?.mietzeiten && can(req, 'miete.ablesung:edit'))) throw verboten('Keine Berechtigung, Zählerstände zu löschen.');
  if (!w) return;
  await ablesungErlaubt(req, o, a.zaehler_id, a.datum);
  if (!a.erfasst_von || a.erfasst_von !== req.user?.id) throw verboten('Du kannst nur Zählerstände löschen, die du selbst erfasst hast.');
}

/** Stand erfassen: Mieter nur für Tage ihrer Mietzeit und höchstens zwei Wochen nach dem Auszug */
export async function ablesungErlaubt(req: FastifyRequest, o: number, zaehlerId: number, datum: string): Promise<void> {
  const w = await wohnungen(req, o);
  if (!w) return;
  const [z] = await sql`select einheit_id from miete.zaehler where id = ${zaehlerId}`;
  const zeiten = sichtZeiten(w, (z?.einheit_id as number | null) ?? null);
  if (!inZeiten(zeiten?.filter((x) => !x.bis || plusTage(x.bis, 14) >= tagHeute()) ?? null, datum)) throw verboten('Zählerstände erfasst du nur für deine Mietzeit.');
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

async function rumpfPruefen(req: FastifyRequest, b: Map<number, Wohnbereich | null>, schluessel: string) {
  const zid = Number((req.body as Record<string, unknown> | undefined)?.zaehler_id);
  if (!zid || !['POST /versorgung', 'PUT /versorgung/:id'].includes(schluessel)) return;
  const [ort] = await ueberZaehler(zid);
  if (ort) ortPruefen(b, ort as unknown as Ort, schluessel);
}
