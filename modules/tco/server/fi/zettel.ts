/**
 * Clubhausabrechnung („Aus Zetteln übernehmen“ in der manuellen Buchung): Zettel und Bons liegen in Paperless (Foto, Scan oder
 * vorhandener Beleg), die KI liest und ordnet zu, gerechnet wird in `zettel-logik.ts`, gebucht erst nach Bestätigung.
 * Die Anweisung an die KI steht in `prompts/clubhausabrechnung.md` (von Torsten, 30.12.2026).
 *
 * An die Anthropic-API gehen die Belege, die ausgewählten früheren Abrechnungen, die Kassenausgaben der letzten 12 Monate mit Text
 * (für die Doppelprüfung), Kontierungsbeispiele und die erlaubten Konten – nichts aus dem Mitgliederstamm, keine Preisliste.
 * Modell über `ZETTEL_KI_MODELL`.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { change, requireAuth } from '../../../../server/src/auth.js';
import { APP_ROOT } from '../../../../server/src/config.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { funktionAktiv, funktionAusText } from '../../../../server/src/funktionsschalter.js';
import { heute } from '../../../../server/src/datum.js';
import { betragText } from '../../../../server/src/zahlen.js';
import { fiDokumentPruefen } from '../dokumentfreigabe.js';
import { dat } from '../format.js';
import { F_MANUELL, TCO_FUNKTIONEN } from '../funktionen.js';
import { kiFragen, kiVerfuegbar, type KiInhalt } from '../ki.js';
import { DB, liste, paperless, plAktiv, vereinLesen, type Db } from '../verein.js';
import { belegeMelden } from './belege.js';
import { notizAnlegen, umsaetzeBuchen } from './buchen.js';
import { kontenLesen } from './daten.js';
import { kassenstuerze } from './kassensturz.js';
import { abrechnungAblegen, eigeneSeiten } from './zettel-aufstellung.js';
import { abrechnungLesen, belegText, buchungenBilden, cent, notizBilden, offenePunkte, type Eingaben, type Preis, type Vorbild } from './zettel-logik.js';

export const ZETTEL_MODELL_STANDARD = 'claude-sonnet-5-6';
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_BILD = 5 * 1024 * 1024;
const BILDER = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const AUSWEG = '„Text einfügen“ verwenden';
/** Konten, die die Anweisung nennt – immer erlaubt, auch wenn sie an der Kasse noch nie vorkamen */
const KONTEN_DER_ANWEISUNG = ['4650', '3200', '4260', '4980', '4285'];

const oderNull = (typ: string) => ({ anyOf: [{ type: typ }, { type: 'null' }] });
const objekt = (properties: Record<string, unknown>) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
const viele = (items: Record<string, unknown>) => ({ type: 'array', items });
const text = { type: 'string' }, ganzzahl = { type: 'integer' };
/** Form der Antwort – dieselben Felder wie im Abschnitt AUSGABE der Anweisung */
export const ABRECHNUNG_SCHEMA = objekt({
  positionen: viele(objekt({
    id: text, block: text, datum: oderNull('string'), text, berechnung: oderNull('string'), betrag_cent: ganzzahl, bon_gesamt_cent: oderNull('integer'), pfand_cent: oderNull('integer'),
    konto: oderNull('string'), status: { type: 'string', enum: ['verrechnen', 'doppelt', 'unklar'] }, status_grund: text, fi_beleg_alt: oderNull('string'),
    nachweis: { type: 'string', enum: ['bon', 'zettel', 'teilweise', 'keiner'] }, nachweis_text: text, belegt_cent: ganzzahl, seiten: viele(ganzzahl), vermerk: oderNull('string'), sicher: { type: 'boolean' },
  })),
  summenzettel: viele(objekt({ name: text, seite: ganzzahl, notierte_summe_cent: oderNull('integer'), enthaelt: viele(text), untergeordnet_zu_position: oderNull('string') })),
  unterpositionen: viele(objekt({ zu_position: text, datum: oderNull('string'), betrag_cent: ganzzahl, nachweis_text: text })),
  widersprueche: viele(objekt({ position: text, beschreibung: text })),
  rueckfragen: viele(objekt({ position: text, frage: text, auswirkung_cent: oderNull('integer') })),
});

const ANWEISUNG_DATEI = path.join(APP_ROOT, 'modules', 'tco', 'server', 'fi', 'prompts', 'clubhausabrechnung.md');
export interface AnweisungWerte { VORHERIGE_ABRECHNUNGEN: string; KASSENBUCHUNGEN: string; KONTENLISTE: string; KONTIERUNGSBEISPIELE: string; JAHR: string }
/** Anweisung an die KI aus der MD-Datei: Kommentare entfernen, Platzhalter füllen (leer = „keine“) */
export function zettelAnweisung(werte: AnweisungWerte): string {
  return fs.readFileSync(ANWEISUNG_DATEI, 'utf8').replace(/\r\n/g, '\n').replace(/<!--[\s\S]*?-->/g, '').trim()
    .replace(/\{\{(\w+)\}\}/g, (ganz, name: string) => (name in werte ? werte[name as keyof AnweisungWerte] || 'keine' : ganz));
}

const ohneStorno = (db: Db) => db`k.storno_zu is null and not exists (select 1 from tco.fibuchungen x where x.storno_zu = k.internenr)`;

/** frühere Auslagen an diesem Geldkonto (24 Monate, ohne Storno): Text und Gegenkonto für den Vorschlag */
export async function vorbilderLesen(db: Db, konto: string): Promise<Vorbild[]> {
  const z = await db`
    select g.konto, coalesce(nullif(g.text, ''), k.text, '') as text
      from tco.fibuchungen k join tco.fibuchungen g on g.internenr = k.internenr and g.konto <> k.konto
      left join tco.fikonten s on s.konto = g.konto
     where k.konto = ${konto} and k.haben > 0 and coalesce(g.soll, 0) > 0 and coalesce(s.kennzahl, '') not in ('BA', 'BK')
       and k.datum >= current_date - interval '24 months' and ${ohneStorno(db)}
     order by k.datum desc, k.internenr desc, g.posnr limit 1500`;
  return z.map((r) => ({ konto: String(r.konto), text: String(r.text) }));
}

/** interne Nummern der Buchungen, an denen eines der Dokumente hängt */
const buchungenZu = (db: Db, doks: number[]) => db`select internenr from tco.fipapermap where ltrim(doknr, '0') in ${db(doks.map(String))}`;

/** frühere Abrechnungen zum Vergleich: ohne die gelesenen Dokumente und ohne solche, die an denselben Buchungen hängen (deren eigene Abrechnung) */
async function vergleichsDoks(db: Db, doks: number[], fruehere: number[]): Promise<number[]> {
  const kandidaten = [...new Set(fruehere)].filter((d) => !doks.includes(d));
  if (!doks.length || !kandidaten.length) return kandidaten;
  const z = await db`select distinct ltrim(doknr, '0') as dok from tco.fipapermap where internenr in (${buchungenZu(db, doks)})`;
  const eigene = new Set(z.map((r) => Number(r.dok)));
  return kandidaten.filter((d) => !eigene.has(d));
}

/**
 * Kassenausgaben für die Doppelprüfung, je Gegenkonto-Zeile (12 Monate, ohne Storno und ohne Umbuchungen auf Geldkonten). Buchungen,
 * an denen die gelesenen Dokumente selbst hängen, zählen nicht: sonst wäre beim erneuten Lesen jede Position „doppelt“.
 */
async function kassenausgaben(db: Db, konto: string, doks: number[]): Promise<string> {
  const z = await db`
    select k.internenr, k.belnr, k.datum::text as datum, coalesce(k.text, '') as kopf, coalesce(g.text, '') as text, g.konto, g.soll::float8 as betrag,
           (select string_agg(n.notiz, ' ' order by n.erstellt_am) from tco.finotiz n where n.internenr = k.internenr) as notiz
      from tco.fibuchungen k join tco.fibuchungen g on g.internenr = k.internenr and g.konto <> k.konto
      left join tco.fikonten s on s.konto = g.konto
     where k.konto = ${konto} and k.haben > 0 and coalesce(g.soll, 0) > 0 and coalesce(s.kennzahl, '') not in ('BA', 'BK')
       and k.datum >= current_date - interval '12 months' and ${ohneStorno(db)} and k.internenr not in (${buchungenZu(db, doks)})
     order by k.datum desc, k.internenr desc, g.posnr limit 500`;
  const zeilen: string[] = [];
  let vorige = '';
  for (const r of z) {
    const was = r.text && r.text !== r.kopf ? `${r.kopf}: ${r.text}` : r.kopf;
    const notiz = r.notiz && r.internenr !== vorige ? ` | Notiz: ${String(r.notiz).replace(/\s+/g, ' ').slice(0, 1500)}` : '';
    zeilen.push(`${dat(r.datum)} | ${was} | ${betragText(r.betrag)} € | ${belegText(r.belnr, r.internenr)} | Konto ${r.konto}${notiz}`);
    vorige = r.internenr;
  }
  return zeilen.length ? `\n${zeilen.join('\n')}` : '';
}

/** Clubhaus-Preisliste mit allen Preisständen – Hinweis bei Positionen ohne Betrag (Strichlisten) */
export async function preiseLesen(db: Db): Promise<Preis[]> {
  const z = await db`select text, preis::float8 as preis, to_char(valid_from, 'YYYY-MM-DD') as ab, to_char(valid_to, 'YYYY-MM-DD') as bis
                       from tco.produkte where length(prod_key) = 3 and prod_key >= '100' and prod_key <= '399' and coalesce(preis, 0) > 0 and coalesce(text, '') <> ''
                      order by prod_key, valid_from`;
  return z.map((r) => ({ text: String(r.text).replace(/\s+/g, ' ').trim(), preis: Number(r.preis), ab: String(r.ab), bis: String(r.bis) }));
}

/** Dokumente an früheren Clubhauseinnahmen (24 Monate): das sind die bisherigen Abrechnungen */
async function fruehereAbrechnungen(db: Db, konto: string, einnahme: string) {
  const z = await db`
    select ltrim(m.doknr, '0') as dok, max(k.datum)::text as datum, max(k.haben + k.soll)::float8 as betrag
      from tco.fibuchungen k join tco.fibuchungen g on g.internenr = k.internenr and g.konto = ${einnahme} and g.haben > 0
      join tco.fipapermap m on m.internenr = k.internenr
     where k.konto = ${konto} and k.soll > 0 and k.datum >= current_date - interval '24 months' and ${ohneStorno(db)}
     group by 1 order by 2 desc, 1 desc limit 6`;
  return z.filter((r) => Number(r.dok) > 0).map((r) => ({ dok: Number(r.dok), datum: String(r.datum), betrag: Number(r.betrag) }));
}

/** gebuchte Einzahlungen von der Kasse auf ein Bankkonto (120 Tage) */
async function einzahlungen(db: Db, konto: string, nr?: string) {
  const z = await db`
    select k.internenr, k.belnr, k.datum::text as datum, k.haben::float8 as betrag
      from tco.fibuchungen k
     where k.konto = ${konto} and k.haben > 0 and ${ohneStorno(db)} ${nr ? db`and k.internenr = ${nr}` : db`and k.datum >= current_date - interval '120 days'`}
       and exists (select 1 from tco.fibuchungen g join tco.fikonten s on s.konto = g.konto and s.kennzahl in ('BA', 'BK') where g.internenr = k.internenr and g.konto <> k.konto)
     order by k.datum desc, k.internenr desc limit 20`;
  return z.map((r) => ({ nr: String(r.internenr), beleg: (r.belnr as string | null) || null, datum: String(r.datum), betrag: cent(Number(r.betrag)) }));
}

/** Buchungen am Geldkonto nach dem Stichtag der letzten Zählung (Cent) */
async function seitStichtag(db: Db, konto: string, stichtag: string | null): Promise<number> {
  if (!stichtag) return 0;
  const [s] = await db`select coalesce(sum(coalesce(soll, 0) - coalesce(haben, 0)), 0)::float8 as s from tco.fibuchungen where konto = ${konto} and datum > ${stichtag}`;
  return cent(Number(s.s));
}

const schutz = () => {
  const f = TCO_FUNKTIONEN.find((x) => x.id === F_MANUELL)!;
  if (!funktionAktiv(f.id)) throw new BusinessError(funktionAusText(f.text), 403);
};
const kontoSchema = z.string().regex(/^\d{1,10}$/, 'Konto fehlt');
const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT');
const dokId = z.coerce.number().int().positive().max(999999);
const betrag = z.number().int().min(-99_999_999).max(99_999_999);
const kurz = (n: number) => z.string().max(n).default('');

const abrechnungSchema = z.object({
  positionen: z.array(z.object({
    id: z.string().min(1).max(30), block: z.string().max(60), datum: datum.nullable(), text: kurz(100), berechnung: kurz(120), betrag, bonGesamt: betrag.nullable(), pfand: betrag.nullable(),
    konto: kurz(10), status: z.enum(['verrechnen', 'doppelt', 'unklar']), statusGrund: kurz(300), fiBelegAlt: kurz(80), nachweis: z.enum(['bon', 'zettel', 'teilweise', 'keiner']),
    nachweisText: kurz(300), belegt: betrag, seiten: z.array(z.number().int().positive()).max(100), vermerk: kurz(200), sicher: z.boolean(), hinweis: kurz(200),
  })).max(400),
  summenzettel: z.array(z.object({ name: kurz(60), seite: z.number().int().nullable(), notiert: betrag.nullable(), enthaelt: z.array(z.string().max(30)).max(400), zuPosition: z.string().max(30).nullable() })).max(100),
  unterpositionen: z.array(z.object({ position: z.string().max(30), datum: datum.nullable(), betrag, nachweisText: kurz(200) })).max(400),
  widersprueche: z.array(z.object({ position: kurz(30), text: kurz(400) })).max(200),
  rueckfragen: z.array(z.object({ position: kurz(30), frage: kurz(400), auswirkung: betrag.nullable(), erledigt: z.boolean() })).max(200),
});
const eingabenSchema = z.object({
  name: z.string().trim().max(60).default(''), datum, bar: betrag.min(0, 'Der bar übergebene Betrag darf nicht negativ sein').nullable(), verrechnet: z.boolean().nullable(), erstattet: z.boolean(),
  bestand: betrag.nullable(), stichtag: datum.nullable(), bank: z.object({ betrag, nr: z.string().regex(/^\d{1,10}$/).nullable() }).nullable(), bestaetigt: z.boolean(),
});

const benutzer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';

export function zettelRoutes(app: FastifyInstance, recht: string) {
  /** Vorgaben des Dialogs: KI eingerichtet?, Konten, letzter Kassensturz, Bankeinzahlungen, frühere Abrechnungen */
  app.get('/fi/zettel', { preHandler: requireAuth(recht) }, async (req) => {
    schutz();
    const { konto } = z.object({ konto: kontoSchema }).parse(req.query);
    const v = await vereinLesen();
    const [sturz] = await kassenstuerze(DB, konto);
    return {
      ki: kiVerfuegbar(), paperless: plAktiv(v), einnahmenKonto: v.ch_konto_einnahmen, bankKonto: liste(v.fi_bankkonten)[0] ?? '', vorbilder: await vorbilderLesen(DB, konto),
      zaehlung: sturz ? { stichtag: sturz.stichtag, bestand: cent(sturz.gezaehlt), seit: await seitStichtag(DB, konto, sturz.stichtag) } : null,
      einzahlungen: await einzahlungen(DB, konto), fruehere: await fruehereAbrechnungen(DB, konto, String(v.ch_konto_einnahmen ?? '')),
    };
  });

  app.post('/fi/zettel/lesen', { preHandler: requireAuth(recht) }, async (req) => {
    schutz();
    const b = z.object({
      konto: kontoSchema, doks: z.array(dokId).min(1, 'Bitte ein Dokument wählen').max(10, 'Höchstens 10 Dokumente auf einmal'),
      fruehere: z.array(dokId).max(3, 'Höchstens 3 frühere Abrechnungen').default([]), jahr: z.coerce.number().int().min(2000).max(2100).optional(),
    }).parse(req.body);
    if (!kiVerfuegbar()) throw new BusinessError(`Die KI-Erkennung ist nicht eingerichtet (ANTHROPIC_API_KEY fehlt) – bitte ${AUSWEG}.`);
    const v = await vereinLesen();
    if (!plAktiv(v)) throw new BusinessError('Paperless ist nicht eingerichtet (TC Oberthal → Stammdaten).');
    if (!liste(v.fi_manuell_konten).includes(b.konto)) throw new BusinessError(`Konto ${b.konto} ist nicht für manuelle Buchungen hinterlegt.`);
    const doks = [...new Set(b.doks)];
    const fruehere = await vergleichsDoks(DB, doks, b.fruehere);
    const inhalt: KiInhalt[] = [];
    const seiten: { dok: number; von: number; bis: number }[] = [];
    let bytes = 0, seite = 0;
    for (const id of [...doks, ...fruehere]) {
      const neu = doks.includes(id);
      await fiDokumentPruefen(DB, v, id);
      // das Original wie im Anhang des PDF; Paperless’ Archivfassung nur für Bilder (z. B. HEIC)
      const original = await paperless(v).download(id, true);
      const d = original.data.subarray(0, 5).toString('latin1') === '%PDF-' ? original : await paperless(v).download(id);
      const typ = d.contentType.split(';')[0].trim().toLowerCase();
      const pdf = d.data.subarray(0, 5).toString('latin1') === '%PDF-';
      if (!pdf && !BILDER.includes(typ)) throw new BusinessError(`Dokument ${id} ist weder PDF noch Bild und kann nicht gelesen werden.`);
      if (!pdf && d.data.length > MAX_BILD) throw new BusinessError(`Das Bild in Dokument ${id} ist zu groß (höchstens 5 MB) – bitte als PDF ablegen, z. B. mit „Scannen“.`);
      // eine schon angehängte Abrechnung gehört nicht zu den neuen Belegen: nur die eigenen Seiten lesen
      const eigen = pdf && neu ? await eigeneSeiten(d.data) : { data: d.data, anzahl: 1 };
      bytes += eigen.data.length;
      if (bytes > MAX_BYTES) throw new BusinessError('Die Dokumente sind zusammen zu groß (höchstens 20 MB) – bitte weniger frühere Abrechnungen wählen oder in mehreren Durchgängen übernehmen.');
      if (neu) {
        seiten.push({ dok: id, von: seite + 1, bis: seite + eigen.anzahl });
        inhalt.push({ type: 'text', text: `Neue Belege, Seite ${seite + 1}${eigen.anzahl > 1 ? ` bis ${seite + eigen.anzahl}` : ''}:` });
        seite += eigen.anzahl;
      } else inhalt.push({ type: 'text', text: `Frühere Abrechnung ${fruehere.indexOf(id) + 1} (nur zum Vergleich, keine neuen Belege), Seiten ab 1:` });
      inhalt.push({ type: pdf ? 'document' : 'image', source: { type: 'base64', media_type: pdf ? 'application/pdf' : typ, data: eigen.data.toString('base64') } });
    }
    const h = heute();
    const vorbilder = await vorbilderLesen(DB, b.konto);
    const konten = (await kontenLesen(DB, b.jahr ?? Number(h.slice(0, 4)))).filter((k) => k.aktiv && k.konto !== b.konto && !['BA', 'BK'].includes(k.kennzahl ?? ''));
    // erlaubt sind die an der Kasse üblichen Konten und die der Anweisung; ohne Verlauf alle Aufwandskonten
    const ueblich = new Set([...vorbilder.map((x) => x.konto), ...KONTEN_DER_ANWEISUNG]);
    const erlaubt = konten.filter((k) => ueblich.has(k.konto) || (!vorbilder.length && k.konto.startsWith('4')));
    const beispiele = [...new Set(vorbilder.map((x) => `${x.text} → ${x.konto}`))].slice(0, 80);
    inhalt.push({ type: 'text', text: zettelAnweisung({
      VORHERIGE_ABRECHNUNGEN: fruehere.map((d, i) => `Frühere Abrechnung ${i + 1} (Paperless ${d}), oben nach den neuen Belegen angehängt; verweise darauf mit „Frühere Abrechnung ${i + 1}, Seite n“`).join('; '),
      KASSENBUCHUNGEN: await kassenausgaben(DB, b.konto, doks),
      KONTENLISTE: erlaubt.map((k) => `${k.konto} ${k.name}`.trim()).join(', '),
      KONTIERUNGSBEISPIELE: beispiele.length ? `\n${beispiele.join('\n')}` : '',
      JAHR: String(b.jahr ?? h.slice(0, 4)),
    }) });
    const antwort = await kiFragen({
      modell: process.env.ZETTEL_KI_MODELL?.trim() || ZETTEL_MODELL_STANDARD, maxTokens: 32_000, schema: ABRECHNUNG_SCHEMA, inhalt, ausweg: AUSWEG, timeoutMs: 300_000, effort: 'high',
    });
    let roh: unknown;
    try { roh = JSON.parse(antwort); } catch { throw new BusinessError(`Die Antwort der KI war nicht lesbar – bitte noch einmal versuchen oder ${AUSWEG}.`); }
    const abrechnung = abrechnungLesen(roh, { heute: h, konten: new Set(erlaubt.map((k) => k.konto)), seiten: seite, preise: await preiseLesen(DB) });
    if (!abrechnung.positionen.length) throw new BusinessError(`Auf dem Dokument wurden keine Auslagen gefunden – bitte Foto prüfen oder ${AUSWEG}.`);
    const zu = await DB`
      select distinct ltrim(m.doknr, '0') as dok, m.internenr, (select max(k.belnr) from tco.fibuchungen k where k.internenr = m.internenr and k.konto = ${b.konto}) as belnr
        from tco.fipapermap m where ltrim(m.doknr, '0') in ${DB(doks.map(String))} order by 1, 2`;
    const schonGebucht = doks.map((dok) => ({ dok, buchungen: zu.filter((r) => Number(r.dok) === dok).map((r) => belegText(r.belnr, r.internenr)) })).filter((s) => s.buchungen.length);
    return { abrechnung, seiten, fruehere, schonGebucht };
  });

  /** Abrechnung buchen: alles wird hier noch einmal geprüft und gerechnet; danach Notiz am Beleg und PDF in Paperless */
  app.post('/fi/zettel/buchen', { preHandler: requireAuth(recht) }, async (req) => {
    schutz();
    const b = z.object({ konto: kontoSchema, doks: z.array(dokId).max(20).default([]), fruehere: z.array(dokId).max(3).default([]), abrechnung: abrechnungSchema, eingaben: eingabenSchema }).parse(req.body);
    const v = await vereinLesen();
    if (!liste(v.fi_manuell_konten).includes(b.konto)) throw new BusinessError(`Konto ${b.konto} ist nicht für manuelle Buchungen hinterlegt.`);
    const doks = [...new Set(b.doks)];
    const fruehere = await vergleichsDoks(DB, doks, b.fruehere); // wie beim Lesen, damit „Frühere Abrechnung n“ dasselbe Dokument meint
    for (const id of [...doks, ...fruehere]) await fiDokumentPruefen(DB, v, id);
    let bank: Eingaben['bank'] = b.eingaben.bank ? { ...b.eingaben.bank, datum: b.eingaben.datum } : null;
    if (bank?.nr) {
      // schon gebucht: Betrag und Datum kommen aus der Buchung, nicht aus dem Dialog
      const [e] = await einzahlungen(DB, b.konto, bank.nr);
      if (!e) throw new BusinessError(`Buchung ${Number(bank.nr)} ist keine Bankeinzahlung von Konto ${b.konto}.`);
      bank = e;
    }
    const eingaben: Eingaben = { ...b.eingaben, bank, erstattet: b.eingaben.verrechnet === false && b.eingaben.erstattet, seitZaehlung: await seitStichtag(DB, b.konto, b.eingaben.stichtag) };
    const offen = offenePunkte(b.abrechnung, eingaben);
    if (offen.length) throw new BusinessError(`Bitte zuerst klären:\n${offen.map((o) => o.text).join('\n')}`);
    const einnahme = String(v.ch_konto_einnahmen ?? ''), bankKonto = liste(v.fi_bankkonten)[0] ?? '';
    const saetze = buchungenBilden(b.abrechnung, eingaben, { einnahme, bank: bankKonto });
    if (saetze.some((s) => s.positionen.some((p) => !p.konto))) throw new BusinessError('Für die Buchung fehlt ein Konto: bitte Clubhauseinnahme und Bankkonto in den Einstellungen prüfen.');
    if (!saetze.length) throw new BusinessError('Es gibt nichts zu buchen.');
    const notiz = notizBilden(b.abrechnung, eingaben);
    const wer = benutzer(req);
    const gebucht = await change(req, async (tx) => {
      const r = await umsaetzeBuchen(tx, saetze.map((s) => ({ konto: b.konto, datum: eingaben.datum, text: s.text, betrag: s.betrag / 100, belege: doks,
        positionen: s.positionen.map((p) => ({ gkonto: p.konto, betrag: p.betrag / 100, text: p.text || null })) })), wer);
      await notizAnlegen(tx, r[0].internenr, notiz, wer, 6000);
      return r;
    }, { action: 'BUCHEN' });
    const warnungen = plAktiv(v) ? await belegeMelden(v, gebucht) : [];
    const pdf = await abrechnungAblegen(DB, v, { konto: b.konto, benutzer: wer, doks, fruehere, abrechnung: b.abrechnung, eingaben, notiz, bankKonto,
      saetze: saetze.map((s, i) => ({ ...s, beleg: belegText(gebucht[i].belnr, gebucht[i].internenr) })) });
    const nrn = gebucht.map((g) => g.belnr);
    return {
      gebucht, notiz, warnungen: [...warnungen, ...pdf.warnungen],
      text: `Clubhausabrechnung gebucht: ${gebucht.length === 1 ? `FI-Beleg ${nrn[0]}` : `${gebucht.length} FI-Belege (${nrn[0]} bis ${nrn[nrn.length - 1]})`}${pdf.text ? `, ${pdf.text}` : ''}`,
    };
  });
}
