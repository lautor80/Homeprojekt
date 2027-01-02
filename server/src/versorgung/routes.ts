import { z } from 'zod';
import type { FastifyRequest } from 'fastify';
import type { ServerModule } from '../module.js';
import { sql, type Tx } from '../db.js';
import { change, requireAuth } from '../auth.js';
import { BusinessError } from '../errors.js';
import { heute as tagHeute } from '../datum.js';
import { entschluesseln, verschluesseln } from '../geheimnis.js';
import { pdfScanText, pdfText } from '../lib/texterkennung.js';
import { anlagenRoutes, dateiBody, dateiInhalt, type AnlagenArt } from './anlagen.js';
import { vertragErkennen } from './erkennung.js';
import { liefernd, ueberschneidung, type Versorgung } from './vertrag.js';
import { plusTage, r2 } from './zeitraum.js';

/**
 * Versorgungsverträge pflegen (seit 02.01.2027 gemeinsam für Vermietung und Zählerstände des Vereins): Vertrag anlegen, ändern,
 * löschen, Vorgänger beenden, Preise ab Stichtag, Online-Zugang, Vorbelegung aus einer Auftrags-/Vertragsbestätigung (Text lokal
 * per pdftotext, ohne KI) und Anlagen. Tabellen je Modul gleich aufgebaut: <modul>.versorgung, versorgung_preise, versorgung_anlagen.
 * Die Auswertung (GET /versorgung) liefert jedes Modul selbst (auswertung.ts), weil Zähler und Stände dort verschieden liegen.
 */
type App = Parameters<NonNullable<ServerModule['routes']>>[0];
const opt = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum JJJJ-MM-TT');
const datumOpt = datum.nullish().or(z.literal('')).transform((v) => v || null);
const idParam = z.object({ id: z.coerce.number().int().positive() });
const de = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

const vertragFelder = z.object({
  zaehler_id: z.coerce.number().int().positive(),
  status: z.enum(['angebot', 'aktiv', 'gekuendigt', 'beendet']).default('aktiv'),
  anbieter: z.string().trim().min(1, 'Anbieter fehlt').max(200), tarif: opt(200),
  vertragsnummer: opt(100), kundennummer: opt(100), marktlokation: opt(50),
  beginn: datum, ende: datumOpt,
  mindestlaufzeit_monate: z.coerce.number().int().min(0).max(120).default(0),
  frist_wert: z.coerce.number().int().min(0).max(365).default(1),
  frist_einheit: z.enum(['tage', 'wochen', 'monate']).default('monate'),
  verlaengerung_monate: z.coerce.number().int().min(0).max(60).default(0),
  preisgarantie_bis: datumOpt,
  bonus: z.coerce.number().min(0).default(0).transform(r2),
  vorkasse: z.boolean().default(false),
  // geplanter Jahresverbrauch laut Vertrag (Grundlage des Abschlags), in der Preiseinheit (meist kWh)
  verbrauch_plan: z.coerce.number().positive().max(10_000_000).nullish().transform((v) => v ?? null),
  notiz: opt(5000),
  // Online-Zugang zum Kundenportal des Versorgers; ohne Schema wird https:// ergänzt
  zugang_url: opt(1000).transform((v) => (v && !/^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? `https://${v}` : v))
    .refine((v) => { if (!v) return true; try { return /^https?:$/.test(new URL(v).protocol); } catch { return false; } }, 'Adresse des Kundenportals ungültig'),
  zugang_benutzer: opt(200),
});
export type VertragEingabe = z.infer<typeof vertragFelder>;
/** Passwort des Online-Zugangs: fehlt = unverändert, leer/null = löschen (getrennt vom Vertrag, nie in Listen ausgeliefert) */
const passwortBody = z.object({ zugang_passwort: z.string().max(500).nullish() });
const passwortWert = (p: string | null | undefined) => (p === undefined ? undefined : p ? p : null);
const preisBody = z.object({
  gueltig_ab: datum,
  // Cent je Verbrauchseinheit (preis.ts)
  arbeitspreis: z.coerce.number().min(0).max(9999),
  grundpreis: z.coerce.number().min(0).default(0).transform(r2),
  abschlag: z.coerce.number().min(0).nullish().transform((v) => (v == null ? null : r2(v))),
});

export interface ZaehlerErkennen { id: number; bezeichnung: string; nummer: string | null }
export interface VertragsPflege<V extends Versorgung, Z extends object = object> {
  modul: string;
  recht: { display: string; edit: string };
  /** zusätzliche Spalten des Moduls (Vermietung: Kostenart) */
  zusatz?: z.ZodType<Z>;
  /** alle Verträge, die an den Zählern der Anfrage hängen (gewähltes Haus bzw. Verein) – auch solche, die der Benutzer nicht sieht */
  lesen: (req: FastifyRequest) => Promise<V[]>;
  /** Prüfungen des Moduls vor dem Sichern; darf Werte vorbelegen. Rückgabe: Sieht der Benutzer einen Vertrag mit diesem Zeitraum? (fehlt = alle) */
  vorSichern: (req: FastifyRequest, b: VertragEingabe & Z, neu: boolean) => Promise<((v: { beginn: string; ende: string | null }) => boolean) | void>;
  /** Zähler, denen ein ausgelesenes Dokument zugeordnet werden kann */
  zaehler: (req: FastifyRequest) => Promise<ZaehlerErkennen[]>;
  /** Ergänzung zum ausgelesenen Dokument; sichtbar = darf der Benutzer den laufenden Vertrag dieses Zählers sehen? */
  erkannt?: (req: FastifyRequest, zaehlerId: number | null) => Promise<{ zusatz?: Record<string, unknown>; sichtbar?: (v: V) => boolean }>;
  /** Darf der Benutzer das Passwort dieses Vertrags sehen? Wirft sonst */
  zugangPruefen?: (req: FastifyRequest, id: number) => Promise<void>;
  anlagen: Omit<AnlagenArt, 'modul' | 'pfad' | 'recht'>;
}

export function vertragRoutes<V extends Versorgung, Z extends object = object>(app: App, p: VertragsPflege<V, Z>) {
  const T = `${p.modul}.versorgung`, PREISE = `${T}_preise`;
  const edit = { preHandler: requireAuth(p.recht.edit) };
  const body = (roh: unknown): VertragEingabe & Z => {
    const b = { ...vertragFelder.parse(roh), ...(p.zusatz ? p.zusatz.parse(roh) : {}) } as VertragEingabe & Z;
    if (b.ende && b.ende < b.beginn) throw new BusinessError('Das Ende liegt vor dem Beginn.');
    return b;
  };
  const vorhanden = async (req: FastifyRequest, id: number): Promise<V> => {
    const v = (await p.lesen(req)).find((x) => x.id === id);
    if (!v) throw new BusinessError('Versorgungsvertrag nicht gefunden.', 404);
    return v;
  };

  /** neuer Vertrag beendet den laufenden Vertrag desselben Zählers zum Vortag (auf Wunsch) */
  async function pruefenUndVorgaenger(req: FastifyRequest, b: VertragEingabe & Z, id: number | null, vorgaengerBeenden: boolean): Promise<V | null> {
    // Mieter: nur Verträge der eigenen Mietzeit anlegen, ändern und beenden; fremde nicht beim Namen nennen
    const sichtbar = (await p.vorSichern(req, b, id === null)) || (() => true);
    const alle = await p.lesen(req);
    const vorgaenger = vorgaengerBeenden && liefernd(b)
      ? alle.find((v) => sichtbar(v) && v.id !== id && v.zaehler_id === b.zaehler_id && liefernd(v) && v.beginn < b.beginn && (!v.ende || v.ende >= b.beginn)) ?? null
      : null;
    const pruefliste = vorgaenger ? alle.map((v) => (v.id === vorgaenger.id ? { ...v, ende: plusTage(b.beginn, -1) } : v)) : alle;
    if (ueberschneidung({ ...b, id: id ?? 0 }, pruefliste.filter((v) => !sichtbar(v)))) throw new BusinessError('Für diesen Zähler läuft in der Zeit noch ein früherer Vertrag. Bitte wende dich an deinen Vermieter.');
    const fehler = ueberschneidung({ ...b, id: id ?? 0 }, pruefliste);
    if (fehler) throw new BusinessError(fehler);
    return vorgaenger;
  }
  const vorgaengerSetzen = async (tx: Tx, v: V, beginn: string) => {
    const ende = plusTage(beginn, -1);
    await tx`update ${tx(T)} set ende = ${ende}, status = ${ende < tagHeute() ? 'beendet' : 'gekuendigt'} where id = ${v.id}`;
  };
  const vorgaengerText = (v: V | null, beginn: string) => (v ? `${v.anbieter} endet zum ${de(plusTage(beginn, -1))}.` : null);

  /** erster Preis folgt dem Lieferbeginn, wenn er ab dem alten Beginn galt oder erst nach dem neuen beginnt */
  const ersterPreisAbBeginn = async (tx: Tx, id: number, altBeginn: string, neuBeginn: string) => {
    const [erster] = await tx`select id, gueltig_ab::text as gueltig_ab from ${tx(PREISE)} where versorgung_id = ${id} order by gueltig_ab limit 1`;
    if (!erster || erster.gueltig_ab === neuBeginn) return;
    if (erster.gueltig_ab !== altBeginn && erster.gueltig_ab < neuBeginn) return;
    const [belegt] = await tx`select 1 from ${tx(PREISE)} where versorgung_id = ${id} and gueltig_ab = ${neuBeginn}`;
    if (!belegt) await tx`update ${tx(PREISE)} set gueltig_ab = ${neuBeginn} where id = ${erster.id}`;
  };

  app.post('/versorgung', edit, async (req) => {
    const { preis, vorgaengerBeenden, ...rest } = z.object({
      preis: preisBody.omit({ gueltig_ab: true }).nullish(), vorgaengerBeenden: z.boolean().default(false),
    }).passthrough().parse(req.body);
    const b = body(rest);
    const pw = passwortWert(passwortBody.parse(rest).zugang_passwort);
    const vorgaenger = await pruefenUndVorgaenger(req, b, null, vorgaengerBeenden);
    return change(req, async (tx) => {
      if (vorgaenger) await vorgaengerSetzen(tx, vorgaenger, b.beginn);
      const [v] = await tx`insert into ${tx(T)} ${tx({ ...b, zugang_passwort: verschluesseln(pw ?? null) } as any)} returning id`;
      if (preis) await tx`insert into ${tx(PREISE)} ${tx({ ...preis, versorgung_id: v.id, gueltig_ab: b.beginn })}`;
      return { id: v.id as number, vorgaenger: vorgaengerText(vorgaenger, b.beginn) };
    });
  });
  app.put('/versorgung/:id', edit, async (req) => {
    const { id } = idParam.parse(req.params);
    const { vorgaengerBeenden, ...rest } = z.object({ vorgaengerBeenden: z.boolean().default(false) }).passthrough().parse(req.body);
    const b = body(rest);
    const pw = passwortWert(passwortBody.parse(rest).zugang_passwort);
    const vorgaenger = await pruefenUndVorgaenger(req, b, id, vorgaengerBeenden);
    await change(req, async (tx) => {
      if (vorgaenger) await vorgaengerSetzen(tx, vorgaenger, b.beginn);
      const [alt] = await tx`select beginn::text as beginn from ${tx(T)} where id = ${id}`;
      const r = await tx`update ${tx(T)} set ${tx((pw === undefined ? b : { ...b, zugang_passwort: verschluesseln(pw) }) as any)} where id = ${id}`;
      if (r.count === 0) throw new BusinessError('Versorgungsvertrag nicht gefunden.', 404);
      // Lieferbeginn verschoben: der erste Preis wandert mit (galt ab dem alten Beginn oder erst nach dem neuen)
      if (alt && alt.beginn !== b.beginn) await ersterPreisAbBeginn(tx, id, alt.beginn as string, b.beginn);
    });
    return { ok: true, vorgaenger: vorgaengerText(vorgaenger, b.beginn) };
  });
  app.delete('/versorgung/:id', edit, async (req) => {
    const { id } = idParam.parse(req.params);
    const { reason } = z.object({ reason: z.string().trim().min(1, 'Begründung ist Pflicht') }).parse(req.body ?? {});
    await vorhanden(req, id);
    await change(req, (tx) => tx`delete from ${tx(T)} where id = ${id}`, { action: 'LOESCHEN', reason });
    return { ok: true };
  });

  /** Passwort des Online-Zugangs auf Abruf (Anzeigen/Kopieren im Detail) – nur mit Pflegerecht, nie in der Liste */
  app.get('/versorgung/:id/zugang', edit, async (req) => {
    const { id } = idParam.parse(req.params);
    await p.zugangPruefen?.(req, id);
    const [v] = await sql`select zugang_url, zugang_benutzer, zugang_passwort from ${sql(T)} where id = ${id}`;
    if (!v) throw new BusinessError('Versorgungsvertrag nicht gefunden.', 404);
    return { url: v.zugang_url as string | null, benutzer: v.zugang_benutzer as string | null, passwort: entschluesseln(v.zugang_passwort as string | null) };
  });

  // Preise ab Stichtag (Preisänderung = neue Zeile, gleicher Stichtag = ändern)
  app.post('/versorgung/:id/preise', edit, async (req) => {
    const { id } = idParam.parse(req.params);
    const b = preisBody.parse(req.body);
    await change(req, (tx) => tx`insert into ${tx(PREISE)} (versorgung_id, gueltig_ab, arbeitspreis, grundpreis, abschlag)
                                 values (${id}, ${b.gueltig_ab}, ${b.arbeitspreis}, ${b.grundpreis}, ${b.abschlag})
                                 on conflict (versorgung_id, gueltig_ab) do update set arbeitspreis = excluded.arbeitspreis, grundpreis = excluded.grundpreis, abschlag = excluded.abschlag`);
    return { ok: true };
  });
  /** Preis ändern – auch den Stichtag „Gültig ab“ (z. B. Vertrag rückwirkend ab Lieferbeginn) */
  app.put('/versorgung/preise/:id', edit, async (req) => {
    const { id } = idParam.parse(req.params);
    const b = preisBody.parse(req.body);
    await change(req, async (tx) => {
      const [x] = await tx`select versorgung_id from ${tx(PREISE)} where id = ${id}`;
      if (!x) throw new BusinessError('Preis nicht gefunden.', 404);
      const [doppelt] = await tx`select 1 from ${tx(PREISE)} where versorgung_id = ${x.versorgung_id} and gueltig_ab = ${b.gueltig_ab} and id <> ${id}`;
      if (doppelt) throw new BusinessError(`Ab ${de(b.gueltig_ab)} gibt es schon einen Preis – den ändern oder löschen.`);
      await tx`update ${tx(PREISE)} set gueltig_ab = ${b.gueltig_ab}, arbeitspreis = ${b.arbeitspreis}, grundpreis = ${b.grundpreis}, abschlag = ${b.abschlag} where id = ${id}`;
    });
    return { ok: true };
  });
  app.delete('/versorgung/preise/:id', edit, async (req) => {
    const { id } = idParam.parse(req.params);
    await change(req, async (tx) => {
      const [x] = await tx`select versorgung_id from ${tx(PREISE)} where id = ${id}`;
      if (!x) throw new BusinessError('Preis nicht gefunden.', 404);
      const [{ n }] = await tx`select count(*)::int as n from ${tx(PREISE)} where versorgung_id = ${x.versorgung_id}`;
      if (n <= 1) throw new BusinessError('Der letzte Preis eines Vertrags bleibt stehen – ändern statt löschen.');
      await tx`delete from ${tx(PREISE)} where id = ${id}`;
    }, { action: 'LOESCHEN' });
    return { ok: true };
  });

  // Vorbelegung aus einer Auftrags-/Vertragsbestätigung: Text lokal lesen (pdftotext, gescannt: tesseract), Muster erkennen
  app.post('/versorgung/auslesen', edit, async (req) => {
    const d = dateiBody.parse(req.body);
    const pdf = dateiInhalt(d.data);
    if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') return { erkannt: null, text: 'Nur PDFs werden ausgelesen – die Datei wird trotzdem abgelegt.' };
    let text = await pdfText(pdf, 6);
    if (text.replace(/\s/g, '').length < 50) text = await pdfScanText(pdf, 3);
    if (!text.trim()) return { erkannt: null, text: 'Im PDF wurde kein Text erkannt.' };
    const e = vertragErkennen(text);
    const zaehler = await p.zaehler(req);
    const norm = (s: string | null | undefined) => (s ?? '').replace(/[\s-]/g, '').toUpperCase();
    // Zähler: über die erkannte Zählernummer, sonst eine im Text vorkommende Zählernummer
    const z = (e.zaehlernummer ? zaehler.find((x) => x.nummer && norm(x.nummer) === norm(e.zaehlernummer)) : undefined)
      ?? zaehler.find((x) => x.nummer && norm(x.nummer).length >= 6 && norm(text).includes(norm(x.nummer))) ?? null;
    if (z) e.belege.push(`→ Zähler „${z.bezeichnung}“`);
    else if (e.zaehlernummer) e.hinweise.push(`Zählernummer ${e.zaehlernummer} ist keinem Zähler zugeordnet – Zähler wählen.`);
    const mehr = await p.erkannt?.(req, z?.id ?? null);
    const laufend = z ? (await p.lesen(req)).find((v) => v.zaehler_id === z.id && liefernd(v) && (!v.ende || v.ende >= tagHeute()) && (mehr?.sichtbar?.(v) ?? true)) ?? null : null;
    return {
      erkannt: e, zaehler_id: z?.id ?? null, ...mehr?.zusatz,
      laufend: laufend ? { id: laufend.id, anbieter: laufend.anbieter, tarif: laufend.tarif } : null,
      text: e.belege.length ? `Erkannt: ${e.belege.length} Angabe${e.belege.length === 1 ? '' : 'n'}.` : 'Keine Vertragsangaben erkannt.',
    };
  });

  anlagenRoutes(app, { ...p.anlagen, modul: p.modul, pfad: 'versorgung', recht: p.recht });
}

/** Spalten eines Vertrags für die Listen (Tabelle mit Alias v) – ohne Passwort, nur ob eines gesetzt ist */
export const VERTRAG_SPALTEN = `v.id, v.zaehler_id, v.status, v.anbieter, v.tarif, v.vertragsnummer, v.kundennummer, v.marktlokation,
  v.beginn::text as beginn, v.ende::text as ende, v.mindestlaufzeit_monate, v.frist_wert, v.frist_einheit, v.verlaengerung_monate,
  v.preisgarantie_bis::text as preisgarantie_bis, v.bonus::float8 as bonus, v.vorkasse, v.notiz, v.verbrauch_plan::float8 as verbrauch_plan,
  v.zugang_url, v.zugang_benutzer, (v.zugang_passwort is not null) as zugang_passwort_gesetzt`;

export interface VertragZeile extends Versorgung {
  vertragsnummer: string | null; kundennummer: string | null; marktlokation: string | null; notiz: string | null;
  /** Online-Zugang zum Kundenportal; das Passwort selbst nur über GET /versorgung/:id/zugang (Pflegerecht) */
  zugang_url: string | null; zugang_benutzer: string | null; zugang_passwort_gesetzt: boolean;
  zaehler: string; zaehlernummer: string | null;
}

/** Preise zu gelesenen Verträgen ergänzen (aufsteigend nach Stichtag) */
export async function preiseErgaenzen<V extends Versorgung>(modul: string, vs: V[]): Promise<V[]> {
  const ps = await sql`select id, versorgung_id, gueltig_ab::text as gueltig_ab, arbeitspreis::float8 as arbeitspreis, grundpreis::float8 as grundpreis,
                              abschlag::float8 as abschlag from ${sql(`${modul}.versorgung_preise`)} where versorgung_id = any(${vs.map((v) => v.id)}::int[]) order by gueltig_ab`;
  for (const v of vs) v.preise = ps.filter((x) => x.versorgung_id === v.id) as any;
  return vs;
}

/** Anlagen zu Verträgen (Verknüpfungen, nicht die Dateien) */
export const anlagenLesen = (modul: string, ids: number[]) => sql`
  select id, versorgung_id, dateiname, url, groesse, paperless_id, ablage_fehler, erstellt_von,
         to_char(erstellt_am at time zone 'Europe/Berlin', 'YYYY-MM-DD') as erstellt_am from ${sql(`${modul}.versorgung_anlagen`)}
   where versorgung_id = any(${ids}::int[]) order by id`;
